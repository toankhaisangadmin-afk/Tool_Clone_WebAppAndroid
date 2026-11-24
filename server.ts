import 'dotenv/config';
import express from 'express';
import path from 'path';
import dns from 'dns/promises';
import net from 'net';
import {
  formatGeminiError,
  runClonePipeline,
  runRefinePipeline,
} from './shared/clonerCore.ts';

const PORT = Number(process.env.PORT) || 3000;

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
// Express App & API Routes
// ---------------------------------------------------------------------------

const app = express();
app.use(express.json({ limit: '4mb' }));

app.post('/api/clone', async (req, res) => {
  try {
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
      apiKey: process.env.GEMINI_API_KEY,
      extraHostValidator: nodeDnsSsrfGuard,
    });

    res.json({ project });
  } catch (err) {
    console.error('Clone route error:', err);
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.post('/api/refine', async (req, res) => {
  try {
    const { project, instruction } = req.body || {};
    if (!project || typeof instruction !== 'string' || !instruction.trim()) {
      res.status(400).json({ error: 'Thiếu dữ liệu dự án hoặc yêu cầu chỉnh sửa.' });
      return;
    }

    const updatedProject = await runRefinePipeline({
      project,
      instruction,
      apiKey: process.env.GEMINI_API_KEY,
    });

    res.json({ project: updatedProject });
  } catch (err) {
    console.error('Refine route error:', err);
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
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
