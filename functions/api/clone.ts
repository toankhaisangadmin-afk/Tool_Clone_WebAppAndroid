import firebaseConfig from '../../firebase-applet-config.json';
import { formatGeminiError, runClonePipeline } from '../../shared/clonerCore.ts';
import { verifyFirebaseIdToken } from '../../shared/firebaseAuthVerify.ts';
import { buildPackageZipBytes } from '../../shared/packageBuilder.ts';
import { notifySuperadminPackageReady } from '../../shared/emailNotifier.ts';
import type { OutputStack, TargetMode } from '../../src/types/clone.ts';

interface CloudflarePagesContext {
  request: Request;
  env: {
    GEMINI_API_KEY?: string;
    GOOGLE_API_KEY?: string;
    RESEND_API_KEY?: string;
    RESEND_FROM_EMAIL?: string;
    EMAIL_WEBHOOK_URL?: string;
    APP_URL?: string;
  };
}

interface CloneBody {
  target?: string;
  mode?: TargetMode;
  outputStack?: OutputStack;
  customNotes?: string;
}

export async function onRequestPost(context: CloudflarePagesContext): Promise<Response> {
  try {
    const authHeader = context.request.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return new Response(
        JSON.stringify({ error: 'Vui lòng đăng nhập bằng tài khoản Gmail để tiếp tục.' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const idToken = authHeader.slice(7).trim();
    const user = await verifyFirebaseIdToken(idToken, firebaseConfig.projectId);

    const body = (await context.request.json().catch(() => ({}))) as CloneBody;
    const { target, mode = 'auto', outputStack, customNotes = '' } = body;

    if (typeof target !== 'string' || !target.trim()) {
      return new Response(
        JSON.stringify({ error: 'Thiếu đường dẫn URL hoặc Package ID mục tiêu.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const project = await runClonePipeline({
      target,
      mode,
      outputStack,
      customNotes,
      apiKey: context.env.GEMINI_API_KEY || context.env.GOOGLE_API_KEY,
    });

    const pkg = await buildPackageZipBytes(project, {
      moduleSlug: project.integrationModuleSlug,
      isolationStrategy: 'hybrid-safe',
    });

    const emailNotification = await notifySuperadminPackageReady({
      project,
      zipBytes: pkg.bytes.byteLength,
      createdByEmail: user.email,
      resendApiKey: context.env.RESEND_API_KEY,
      resendFromEmail: context.env.RESEND_FROM_EMAIL,
      emailWebhookUrl: context.env.EMAIL_WEBHOOK_URL,
      appUrl: context.env.APP_URL,
    });

    return new Response(
      JSON.stringify({
        project,
        backendPackage: {
          packageId: project.id,
          filename: pkg.filename,
          zipBytes: pkg.bytes.byteLength,
          totalFiles: pkg.totalFiles,
        },
        emailNotification,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Token') || msg.includes('đăng nhập') || msg.includes('Chữ ký')) {
      return new Response(JSON.stringify({ error: msg }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    console.error('Cloudflare /api/clone error:', err);
    const formatted = formatGeminiError(err);
    return new Response(JSON.stringify({ error: formatted.message }), {
      status: formatted.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
