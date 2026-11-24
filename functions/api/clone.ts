import { formatGeminiError, runClonePipeline } from '../../shared/clonerCore.ts';
import type { OutputStack, TargetMode } from '../../src/types/clone.ts';

interface CloudflarePagesContext {
  request: Request;
  env: {
    GEMINI_API_KEY?: string;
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
      apiKey: context.env.GEMINI_API_KEY,
    });

    return new Response(JSON.stringify({ project }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('Cloudflare /api/clone error:', err);
    const formatted = formatGeminiError(err);
    return new Response(JSON.stringify({ error: formatted.message }), {
      status: formatted.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
