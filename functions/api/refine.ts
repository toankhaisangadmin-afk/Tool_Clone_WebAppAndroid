import firebaseConfig from '../../firebase-applet-config.json';
import { formatGeminiError, runRefinePipeline } from '../../shared/clonerCore.ts';
import { verifyFirebaseIdToken } from '../../shared/firebaseAuthVerify.ts';
import { buildPackageZipBytes } from '../../shared/packageBuilder.ts';
import type { CloneProject } from '../../src/types/clone.ts';

interface CloudflarePagesContext {
  request: Request;
  env: {
    GEMINI_API_KEY?: string;
    GOOGLE_API_KEY?: string;
  };
}

interface RefineBody {
  project?: CloneProject;
  instruction?: string;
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
    await verifyFirebaseIdToken(idToken, firebaseConfig.projectId);

    const body = (await context.request.json().catch(() => ({}))) as RefineBody;
    const { project, instruction } = body;

    if (!project || typeof instruction !== 'string' || !instruction.trim()) {
      return new Response(
        JSON.stringify({ error: 'Thiếu dữ liệu dự án hoặc yêu cầu chỉnh sửa.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const updatedProject = await runRefinePipeline({
      project,
      instruction,
      apiKey: context.env.GEMINI_API_KEY || context.env.GOOGLE_API_KEY,
    });

    const pkg = await buildPackageZipBytes(updatedProject, {
      moduleSlug: updatedProject.integrationModuleSlug,
      isolationStrategy: 'hybrid-safe',
    });

    return new Response(
      JSON.stringify({
        project: updatedProject,
        backendPackage: {
          packageId: updatedProject.id,
          filename: pkg.filename,
          zipBytes: pkg.bytes.byteLength,
          totalFiles: pkg.totalFiles,
        },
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
    console.error('Cloudflare /api/refine error:', err);
    const formatted = formatGeminiError(err);
    return new Response(JSON.stringify({ error: formatted.message }), {
      status: formatted.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
