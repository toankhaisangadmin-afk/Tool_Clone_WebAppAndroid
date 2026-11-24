import type { CloneProject, IsolationStrategy } from '../types/clone';

export {
  buildIntegrationPrompt,
  buildPackageVirtualFiles,
  sanitizeModuleSlug,
  type PackageBuildOptions,
  type VirtualPackageFile,
} from '../../shared/packageBuilder';

export async function downloadProtectedPackageFromBackend(params: {
  idToken: string;
  project: CloneProject;
  moduleSlug: string;
  isolationStrategy: IsolationStrategy;
}): Promise<{ blob: Blob; filename: string }> {
  const { idToken, project, moduleSlug, isolationStrategy } = params;

  const res = await fetch('/api/packages/download', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      project,
      moduleSlug,
      isolationStrategy,
    }),
  });

  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      errPayload.error ||
        'Bạn chưa được Superadmin cấp phép tải gói cài đặt này.'
    );
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] || `${moduleSlug}-aistudio-package.zip`;

  return { blob, filename };
}
