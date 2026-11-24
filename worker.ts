import firebaseConfig from './firebase-applet-config.json';
import { onRequestPost as handlePermissionPost } from './functions/api/auth/permission.ts';
import { onRequestPost as handleClonePost } from './functions/api/clone.ts';
import { onRequestPost as handleRefinePost } from './functions/api/refine.ts';
import { onRequestPost as handlePackageDownloadPost } from './functions/api/packages/download.ts';
import {
  checkUserDownloadPermission,
  verifyFirebaseIdToken,
} from './shared/firebaseAuthVerify.ts';

export interface WorkerEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  GEMINI_API_KEY?: string;
  GOOGLE_API_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  EMAIL_WEBHOOK_URL?: string;
  APP_URL?: string;
}

function resolveWorkerEnv(env: WorkerEnv): WorkerEnv {
  const procEnv = typeof process !== 'undefined' ? process.env : undefined;
  return {
    ...env,
    GEMINI_API_KEY: env.GEMINI_API_KEY || procEnv?.GEMINI_API_KEY,
    GOOGLE_API_KEY: env.GOOGLE_API_KEY || procEnv?.GOOGLE_API_KEY,
  };
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const resolvedEnv = resolveWorkerEnv(env);

    if (request.method === 'GET' && pathname === '/api/health') {
      const hasGemini = Boolean(
        (resolvedEnv.GEMINI_API_KEY || resolvedEnv.GOOGLE_API_KEY || '').trim()
      );
      const envKeys = Object.keys(env).filter((k) => k !== 'ASSETS');
      return new Response(
        JSON.stringify({
          ok: true,
          runtime: 'cloudflare-worker',
          geminiConfigured: hasGemini,
          envKeys,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
      );
    }

    if (request.method === 'POST' && pathname === '/api/auth/permission') {
      return handlePermissionPost({ request });
    }

    if (request.method === 'POST' && pathname === '/api/clone') {
      return handleClonePost({ request, env: resolvedEnv });
    }

    if (request.method === 'POST' && pathname === '/api/refine') {
      return handleRefinePost({ request, env: resolvedEnv });
    }

    if (request.method === 'POST' && pathname === '/api/packages/download') {
      return handlePackageDownloadPost({ request });
    }

    const downloadMatch = pathname.match(/^\/api\/packages\/([a-zA-Z0-9_-]{1,128})\/download$/);
    if (request.method === 'GET' && downloadMatch) {
      try {
        const authHeader = request.headers.get('Authorization') || '';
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
        return new Response(
          JSON.stringify({
            error:
              'Trên Cloudflare Worker không lưu ổ đĩa cục bộ; vui lòng mở dự án trong lịch sử trình duyệt hoặc tạo lại bản clone để tải tệp .zip trực tiếp.',
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Xác thực thất bại.';
        return new Response(JSON.stringify({ error: msg }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    if (pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'API endpoint không tồn tại.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
