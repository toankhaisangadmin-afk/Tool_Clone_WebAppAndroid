import { formatGeminiError, runRefinePipeline } from '../../shared/clonerCore.ts';
import type { CloneProject } from '../../src/types/clone.ts';

interface CloudflarePagesContext {
  request: Request;
  env: {
    GEMINI_API_KEY?: string;
  };
}

interface RefineBody {
  project?: CloneProject;
  instruction?: string;
}

export async function onRequestPost(context: CloudflarePagesContext): Promise<Response> {
  try {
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
      apiKey: context.env.GEMINI_API_KEY,
    });

    return new Response(JSON.stringify({ project: updatedProject }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('Cloudflare /api/refine error:', err);
    const formatted = formatGeminiError(err);
    return new Response(JSON.stringify({ error: formatted.message }), {
      status: formatted.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
