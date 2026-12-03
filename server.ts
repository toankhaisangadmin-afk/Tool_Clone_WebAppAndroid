import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import dns from 'dns/promises';
import net from 'net';
import {
  formatGeminiError,
  runClonePipeline,
  runRefinePipeline,
} from './shared/clonerCore.ts';
import {
  checkUserDownloadPermission,
  verifyFirebaseIdToken,
  type VerifiedFirebaseUser,
} from './shared/firebaseAuthVerify.ts';
import { buildPackageZipBytes } from './shared/packageBuilder.ts';
import { notifySuperadminPackageReady } from './shared/emailNotifier.ts';
import type { CloneProject, IsolationStrategy } from './src/types/clone.ts';

const PORT = Number(process.env.PORT) || 3000;
const PACKAGES_DIR = path.resolve(process.cwd(), '.repokit-packages');
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf-8')
);

// In-memory cache backed by disk directory for Node.js runtime
const memoryPackageStore = new Map<string, { bytes: Uint8Array; filename: string }>();

async function saveBackendZip(packageId: string, bytes: Uint8Array, filename: string): Promise<void> {
  if (!SAFE_ID_REGEX.test(packageId)) {
    throw new Error('Mã gói không hợp lệ.');
  }
  memoryPackageStore.set(packageId, { bytes, filename });
  await fsp.mkdir(PACKAGES_DIR, { recursive: true });
  const targetPath = path.resolve(PACKAGES_DIR, `${packageId}.zip`);
  if (!targetPath.startsWith(PACKAGES_DIR + path.sep)) {
    throw new Error('Đường dẫn lưu trữ gói không hợp lệ.');
  }
  await fsp.writeFile(targetPath, bytes);
}

async function loadBackendZip(packageId: string): Promise<{ bytes: Uint8Array; filename: string } | null> {
  if (!SAFE_ID_REGEX.test(packageId)) return null;
  const cached = memoryPackageStore.get(packageId);
  if (cached) return cached;

  const targetPath = path.resolve(PACKAGES_DIR, `${packageId}.zip`);
  if (!targetPath.startsWith(PACKAGES_DIR + path.sep)) return null;

  try {
    const buf = await fsp.readFile(targetPath);
    return { bytes: new Uint8Array(buf), filename: `${packageId}-aistudio-package.zip` };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Node.js DNS-level SSRF IP Guard
// ---------------------------------------------------------------------------

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return false;
}

function isPrivateOrReservedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('fe80:') || normalized.startsWith('ff')) return true;
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    if (net.isIPv4(mapped)) return isPrivateOrReservedIPv4(mapped);
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) return isPrivateOrReservedIPv4(ip);
  if (ipVersion === 6) return isPrivateOrReservedIPv6(ip);
  return true;
}

async function nodeDnsSsrfGuard(url: URL): Promise<void> {
  const hostname = url.hostname.toLowerCase();
  if (net.isIP(hostname) !== 0) {
    if (isBlockedIp(hostname)) {
      throw new Error('Địa chỉ IP đích thuộc phạm vi nội bộ không được phép.');
    }
    return;
  }

  const records = await dns.lookup(hostname, { all: true }).catch(() => []);
  if (!records.length) {
    throw new Error(`Không thể phân giải tên miền: ${hostname}`);
  }
  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error('Tên miền phân giải về địa chỉ mạng nội bộ không hợp lệ.');
    }
  }
}

// ---------------------------------------------------------------------------
// Auth Helper
// ---------------------------------------------------------------------------

async function authenticateBearerRequest(
  req: express.Request
): Promise<{ idToken: string; user: VerifiedFirebaseUser }> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new Error('UNAUTHORIZED: Vui lòng đăng nhập bằng tài khoản Gmail để tiếp tục.');
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    throw new Error('UNAUTHORIZED: Thiếu mã xác thực phiên đăng nhập.');
  }
  const user = await verifyFirebaseIdToken(idToken, firebaseConfig.projectId);
  return { idToken, user };
}

// ---------------------------------------------------------------------------
// Express App & API Routes
// ---------------------------------------------------------------------------

const app = express();
app.use(express.json({ limit: '6mb' }));

app.get('/api/health', (_req, res) => {
  const hasGemini = Boolean(
    (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim()
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    runtime: 'node',
    geminiConfigured: hasGemini,
  });
});

app.post('/api/auth/permission', async (req, res) => {
  try {
    const { idToken, user } = await authenticateBearerRequest(req);
    const perm = await checkUserDownloadPermission({
      idToken,
      user,
      projectId: firebaseConfig.projectId,
      firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
    });
    res.json({
      uid: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
      ...perm,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Xác thực thất bại.';
    res.status(401).json({ error: msg.replace(/^UNAUTHORIZED:\s*/, '') });
  }
});

app.post('/api/clone', async (req, res) => {
  try {
    const { user } = await authenticateBearerRequest(req);
    const { target, mode = 'auto', outputStack, customNotes = '' } = req.body || {};
    if (typeof target !== 'string' || !target.trim()) {
      res.status(400).json({ error: 'Thiếu đường dẫn URL hoặc Package ID mục tiêu.' });
      return;
    }

    const project = await runClonePipeline({
      target,
      mode,
      outputStack,
      customNotes,
      apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
      extraHostValidator: nodeDnsSsrfGuard,
    });

    // Build and store complete installation package in backend
    const pkg = await buildPackageZipBytes(project, {
      moduleSlug: project.integrationModuleSlug,
      isolationStrategy: 'hybrid-safe',
    });
    await saveBackendZip(project.id, pkg.bytes, pkg.filename);

    // Notify superadmin email when clone package finishes
    const emailNotification = await notifySuperadminPackageReady({
      project,
      zipBytes: pkg.bytes.byteLength,
      createdByEmail: user.email,
      resendApiKey: process.env.RESEND_API_KEY,
      resendFromEmail: process.env.RESEND_FROM_EMAIL,
      emailWebhookUrl: process.env.EMAIL_WEBHOOK_URL,
      appUrl: process.env.APP_URL,
    });

    res.json({
      project,
      backendPackage: {
        packageId: project.id,
        filename: pkg.filename,
        zipBytes: pkg.bytes.byteLength,
        totalFiles: pkg.totalFiles,
      },
      emailNotification,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('UNAUTHORIZED:')) {
      res.status(401).json({ error: msg.replace(/^UNAUTHORIZED:\s*/, '') });
      return;
    }
    console.error('Clone route error:', err);
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.post('/api/refine', async (req, res) => {
  try {
    await authenticateBearerRequest(req);
    const { project, instruction } = req.body || {};
    if (!project || typeof instruction !== 'string' || !instruction.trim()) {
      res.status(400).json({ error: 'Thiếu dữ liệu dự án hoặc yêu cầu chỉnh sửa.' });
      return;
    }

    const updatedProject = await runRefinePipeline({
      project,
      instruction,
      apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
    });

    const pkg = await buildPackageZipBytes(updatedProject, {
      moduleSlug: updatedProject.integrationModuleSlug,
      isolationStrategy: 'hybrid-safe',
    });
    await saveBackendZip(updatedProject.id, pkg.bytes, pkg.filename);

    res.json({
      project: updatedProject,
      backendPackage: {
        packageId: updatedProject.id,
        filename: pkg.filename,
        zipBytes: pkg.bytes.byteLength,
        totalFiles: pkg.totalFiles,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('UNAUTHORIZED:')) {
      res.status(401).json({ error: msg.replace(/^UNAUTHORIZED:\s*/, '') });
      return;
    }
    console.error('Refine route error:', err);
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.get('/api/packages/:packageId/download', async (req, res) => {
  try {
    const { idToken, user } = await authenticateBearerRequest(req);
    const perm = await checkUserDownloadPermission({
      idToken,
      user,
      projectId: firebaseConfig.projectId,
      firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
    });

    if (!perm.allowed) {
      res.status(403).json({
        error:
          perm.reason ||
          'Chỉ những tài khoản Gmail được Superadmin cấp phép mới được tải gói cài đặt.',
      });
      return;
    }

    const packageId = req.params.packageId;
    const stored = await loadBackendZip(packageId);
    if (!stored) {
      res.status(404).json({ error: 'Không tìm thấy gói cài đặt trên backend.' });
      return;
    }

    const safeFilename = stored.filename.replace(/[^a-zA-Z0-9._-]/g, '-');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(stored.bytes));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Xác thực thất bại.';
    res.status(401).json({ error: msg.replace(/^UNAUTHORIZED:\s*/, '') });
  }
});

app.post('/api/packages/download', async (req, res) => {
  try {
    const { idToken, user } = await authenticateBearerRequest(req);
    const perm = await checkUserDownloadPermission({
      idToken,
      user,
      projectId: firebaseConfig.projectId,
      firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
    });

    if (!perm.allowed) {
      res.status(403).json({
        error:
          perm.reason ||
          'Chỉ những tài khoản Gmail được Superadmin cấp phép mới được tải gói cài đặt.',
      });
      return;
    }

    const {
      project,
      moduleSlug,
      isolationStrategy = 'hybrid-safe',
      packageLayout,
    } = req.body as {
      project?: CloneProject;
      moduleSlug?: string;
      isolationStrategy?: IsolationStrategy;
      packageLayout?: 'hybrid-module' | 'aistudio-root';
    };

    if (!project || !project.id) {
      res.status(400).json({ error: 'Thiếu thông tin gói dự án để đóng gói.' });
      return;
    }

    const safeLayout =
      packageLayout === 'aistudio-root' || packageLayout === 'hybrid-module'
        ? packageLayout
        : undefined;

    const effectiveSlug = moduleSlug || project.integrationModuleSlug || 'cloned-module';
    const pkg = await buildPackageZipBytes(project, {
      moduleSlug: effectiveSlug,
      isolationStrategy,
      packageLayout: safeLayout,
    });

    await saveBackendZip(project.id, pkg.bytes, pkg.filename);

    const safeFilename = pkg.filename.replace(/[^a-zA-Z0-9._-]/g, '-');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(pkg.bytes));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không thể xuất gói cài đặt.';
    if (msg.startsWith('UNAUTHORIZED:') || msg.includes('Token') || msg.includes('đăng nhập')) {
      res.status(401).json({ error: msg.replace(/^UNAUTHORIZED:\s*/, '') });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// Vite Dev Middleware / Static Production Serving
// ---------------------------------------------------------------------------

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Repokit server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
