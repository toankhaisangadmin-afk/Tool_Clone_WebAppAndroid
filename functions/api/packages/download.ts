import firebaseConfig from '../../../firebase-applet-config.json';
import {
  checkUserDownloadPermission,
  verifyFirebaseIdToken,
} from '../../../shared/firebaseAuthVerify.ts';
import { buildPackageZipBytes } from '../../../shared/packageBuilder.ts';
import type { CloneProject, IsolationStrategy, PackageLayout } from '../../../src/types/clone.ts';

interface CloudflarePagesContext {
  request: Request;
}

interface DownloadBody {
  project?: CloneProject;
  moduleSlug?: string;
  isolationStrategy?: IsolationStrategy;
  packageLayout?: PackageLayout;
}

export async function onRequestPost(context: CloudflarePagesContext): Promise<Response> {
  try {
    const authHeader = context.request.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return new Response(
        JSON.stringify({ error: 'Vui lòng đăng nhập bằng tài khoản Gmail để tải gói cài đặt.' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const idToken = authHeader.slice(7).trim();
    const user = await verifyFirebaseIdToken(idToken, firebaseConfig.projectId);
    const perm = await checkUserDownloadPermission({
      idToken,
      user,
      projectId: firebaseConfig.projectId,
      firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
    });

    if (!perm.allowed) {
      return new Response(
        JSON.stringify({
          error:
            perm.reason ||
            'Chỉ những tài khoản Gmail được Superadmin cấp phép mới được tải gói cài đặt.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const body = (await context.request.json().catch(() => ({}))) as DownloadBody;
    const { project, moduleSlug, isolationStrategy = 'hybrid-safe', packageLayout } = body;

    if (!project || !project.id) {
      return new Response(
        JSON.stringify({ error: 'Thiếu thông tin dự án để đóng gói tải về.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const safeLayout: PackageLayout | undefined =
      packageLayout === 'aistudio-root' || packageLayout === 'hybrid-module'
        ? packageLayout
        : undefined;

    const effectiveSlug = moduleSlug || project.integrationModuleSlug || 'cloned-module';
    const pkg = await buildPackageZipBytes(project, {
      moduleSlug: effectiveSlug,
      isolationStrategy,
      packageLayout: safeLayout,
    });

    const safeFilename = pkg.filename.replace(/[^a-zA-Z0-9._-]/g, '-');
    return new Response(pkg.bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không thể tải gói cài đặt.';
    if (msg.includes('Token') || msg.includes('đăng nhập') || msg.includes('Chữ ký')) {
      return new Response(JSON.stringify({ error: msg }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
