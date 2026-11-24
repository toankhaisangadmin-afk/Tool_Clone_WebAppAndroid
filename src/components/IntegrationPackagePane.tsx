import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  FileArchive,
  Lock,
  PackageCheck,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { SUPERADMIN_EMAIL, type AccessRequestRecord } from '../lib/firebase';
import type { CloneProject, IsolationStrategy } from '../types/clone';
import {
  buildIntegrationPrompt,
  buildPackageVirtualFiles,
  sanitizeModuleSlug,
} from '../utils/zipPackager';

interface IntegrationPackagePaneProps {
  project: CloneProject;
  moduleSlug: string;
  onModuleSlugChange: (slug: string) => void;
  isolationStrategy: IsolationStrategy;
  onIsolationStrategyChange: (strategy: IsolationStrategy) => void;
  isExporting: boolean;
  onExportPackageZip: () => void;
  canDownload: boolean;
  userEmail: string | null;
  myAccessRequest: AccessRequestRecord | null;
  onSubmitAccessRequest: (reason: string) => Promise<void>;
}

export const IntegrationPackagePane: React.FC<IntegrationPackagePaneProps> = ({
  project,
  moduleSlug,
  onModuleSlugChange,
  isolationStrategy,
  onIsolationStrategyChange,
  isExporting,
  onExportPackageZip,
  canDownload,
  userEmail,
  myAccessRequest,
  onSubmitAccessRequest,
}) => {
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [selectedGuideFile, setSelectedGuideFile] = useState<string>('AISTUDIO_INTEGRATION_GUIDE.md');
  const [requestReason, setRequestReason] = useState('');
  const [isSendingRequest, setIsSendingRequest] = useState(false);
  const [requestSentMsg, setRequestSentMsg] = useState<string | null>(null);

  const safeSlug = useMemo(() => sanitizeModuleSlug(moduleSlug), [moduleSlug]);

  const virtualFiles = useMemo(
    () =>
      buildPackageVirtualFiles(project, {
        moduleSlug: safeSlug,
        isolationStrategy,
      }),
    [project, safeSlug, isolationStrategy]
  );

  const integrationPrompt = useMemo(
    () =>
      buildIntegrationPrompt(project, {
        moduleSlug: safeSlug,
        isolationStrategy,
      }),
    [project, safeSlug, isolationStrategy]
  );

  const activePreviewFile = useMemo(
    () =>
      virtualFiles.find((f) => f.path === selectedGuideFile) || virtualFiles[0],
    [virtualFiles, selectedGuideFile]
  );

  const extractedDataJson = useMemo(() => {
    const file = virtualFiles.find((f) => f.path.endsWith('extracted-data.json'));
    return file?.content || '{}';
  }, [virtualFiles]);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(integrationPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(extractedDataJson);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleDownloadJsonOnly = () => {
    if (!canDownload) return;
    const blob = new Blob([extractedDataJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeSlug}-extracted-data.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSendingRequest(true);
    try {
      await onSubmitAccessRequest(requestReason);
      setRequestSentMsg(`Đã gửi yêu cầu cấp phép tới Superadmin (${SUPERADMIN_EMAIL}).`);
      setRequestReason('');
    } finally {
      setIsSendingRequest(false);
    }
  };

  const extracted = project.extractedData;

  return (
    <div className="space-y-6">
      {/* Package Configuration & Conflict Guard */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <PackageCheck className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              <h3 className="font-display text-base font-semibold">
                Gói cài đặt chuẩn AI Studio lưu tại Backend
              </h3>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Gói hoàn chỉnh nằm trên máy chủ backend trong thư mục module{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-800 dark:bg-slate-900 dark:text-slate-200">
                src/modules/{safeSlug}/
              </code>
              . Chỉ Superadmin ({SUPERADMIN_EMAIL}) hoặc tài khoản Gmail được Superadmin cấp phép mới được phép tải về.
            </p>
          </div>

          {canDownload ? (
            <button
              type="button"
              onClick={onExportPackageZip}
              disabled={isExporting}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              <span>
                {isExporting ? 'Đang tải từ Backend...' : `Tải gói từ Backend (${safeSlug}.zip)`}
              </span>
            </button>
          ) : (
            <div className="inline-flex h-10 items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 text-xs font-medium text-amber-800 whitespace-nowrap shrink-0 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              <Lock className="h-3.5 w-3.5" />
              <span>Cần Superadmin cấp phép tải</span>
            </div>
          )}
        </div>

        {!canDownload && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
            <div className="text-xs font-semibold text-amber-900 dark:text-amber-200">
              Tài khoản {userEmail || 'hiện tại'} chưa có quyền tải gói cài đặt
            </div>
            <p className="mt-1 text-xs text-amber-800/90 dark:text-amber-300/90">
              Gói cài đặt đã được đóng gói trên backend và báo về email Superadmin ({SUPERADMIN_EMAIL}).
              {myAccessRequest?.status === 'pending'
                ? ' Yêu cầu của bạn đang chờ Superadmin xét duyệt.'
                : myAccessRequest?.status === 'rejected'
                ? ' Yêu cầu trước đó đã bị từ chối. Bạn có thể gửi lại yêu cầu mới bên dưới.'
                : ' Gửi yêu cầu bên dưới để Superadmin cấp quyền tải về máy.'}
            </p>

            {requestSentMsg && (
              <p className="mt-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {requestSentMsg}
              </p>
            )}

            <form onSubmit={handleRequestSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={requestReason}
                onChange={(e) => setRequestReason(e.target.value)}
                placeholder="Lý do hoặc tên dự án AI Studio cần tích hợp..."
                className="h-9 flex-1 rounded-lg border border-amber-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={isSendingRequest}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 dark:bg-blue-600"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isSendingRequest ? 'Đang gửi...' : 'Gửi yêu cầu cấp phép'}</span>
              </button>
            </form>
          </div>
        )}

        <div className="mt-6 grid gap-5 border-t border-slate-100 pt-5 md:grid-cols-2 dark:border-slate-800/80">
          <div>
            <label
              htmlFor="module-slug-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Định danh Module (Namespace Slug)
            </label>
            <input
              id="module-slug-input"
              type="text"
              value={moduleSlug}
              onChange={(e) => onModuleSlugChange(e.target.value)}
              placeholder="vi-du-duolingo-clone"
              className="mt-2 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              CSS Scope: <span className="font-mono">[data-repokit-scope=&quot;{safeSlug}&quot;]</span> · Storage Prefix:{' '}
              <span className="font-mono">repokit_{safeSlug.replace(/-/g, '_')}_</span>
            </p>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Cơ chế chống xung đột mặc định
            </span>
            <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
              {(
                [
                  { id: 'hybrid-safe', label: 'Hỗn hợp an toàn' },
                  { id: 'iframe-strict', label: 'Iframe cách ly' },
                  { id: 'scoped-native', label: 'React Scope' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onIsolationStrategyChange(opt.id)}
                  className={`rounded-md px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isolationStrategy === opt.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>
                {isolationStrategy === 'scoped-native'
                  ? 'Render trực tiếp React DOM trong vùng CSS cô lập [data-repokit-scope].'
                  : 'Cách ly 100% qua EmbedFrame sandbox, không xung đột Tailwind hay Router.'}
              </span>
            </p>
          </div>
        </div>

        {/* Ready-to-paste AI Studio Prompt */}
        <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Prompt mẫu để tích hợp vào dự án AI Studio đích
            </span>
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {copiedPrompt ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Đã sao chép Prompt</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Sao chép Prompt</span>
                </>
              )}
            </button>
          </div>
          <pre className="mt-2.5 whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
            {integrationPrompt}
          </pre>
        </div>
      </section>

      {/* Extracted Data Inspector */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Dữ liệu đã trích xuất từ nguồn ({extracted?.structuredItems?.length || 0} mục ·{' '}
              {extracted?.sections?.length || 0} phân khu · {extracted?.mediaUrls?.length || 0} tài nguyên ảnh)
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {copiedJson ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedJson ? 'Đã chép JSON' : 'Sao chép JSON'}</span>
            </button>
            {canDownload && (
              <button
                type="button"
                onClick={handleDownloadJsonOnly}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải extracted-data.json</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Danh sách mục dữ liệu trích xuất
            </div>
            {(extracted?.structuredItems || []).length === 0 ? (
              <p className="text-xs text-slate-500">Không có mục dữ liệu cấu trúc riêng biệt.</p>
            ) : (
              <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {extracted.structuredItems.map((item, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                      {item.meta && (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {item.meta}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {item.description}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Cấu trúc phân khu & Tài nguyên liên kết
            </div>
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {(extracted?.sections || []).map((sec, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {sec.heading}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {sec.summary}
                  </p>
                </div>
              ))}
              {(extracted?.mediaUrls || []).length > 0 && (
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    URL tài nguyên đa phương tiện ({extracted.mediaUrls.length})
                  </div>
                  <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {extracted.mediaUrls.slice(0, 8).map((u, i) => (
                      <li key={i} className="truncate">
                        {u}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>

        {extracted?.extractionEvidence && (
          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Bằng chứng phân tích kỹ thuật &amp; giới hạn nguồn
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums dark:text-slate-400">
              <span>
                Framework:{' '}
                <strong className="font-medium text-slate-900 dark:text-slate-100">
                  {extracted.extractionEvidence.frameworkHints.length > 0
                    ? extracted.extractionEvidence.frameworkHints.join(', ')
                    : 'HTML / Chuẩn web'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>{extracted.extractionEvidence.scriptsDetected} script</span>
              <span aria-hidden="true">·</span>
              <span>{extracted.extractionEvidence.stylesheetsInspected} stylesheet đã đọc</span>
              <span aria-hidden="true">·</span>
              <span>{extracted.extractionEvidence.sourceMapFilesFound} source-map</span>
              <span aria-hidden="true">·</span>
              <span>{extracted.extractionEvidence.discoveredRoutes.length} route nội bộ</span>
            </div>
            {extracted.extractionEvidence.recoveredSourcePaths.length > 0 && (
              <div className="mt-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Module khôi phục từ source-map:{' '}
                {extracted.extractionEvidence.recoveredSourcePaths.slice(0, 6).join(', ')}
              </div>
            )}
            {extracted.extractionEvidence.limitations.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-amber-700 dark:text-amber-400">
                {extracted.extractionEvidence.limitations.map((lim, idx) => (
                  <li key={idx}>{lim}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Package Tree & Integration Guide Preview */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FileArchive className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cấu trúc gói cài đặt (.zip) & Tài liệu tích hợp
            </h3>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {virtualFiles.length + project.files.length + 1} tệp trong gói
          </span>
        </div>

        <div className="grid md:grid-cols-[280px_1fr]">
          <ul className="max-h-96 overflow-y-auto border-b border-slate-200 bg-slate-50 p-2 space-y-1 md:border-b-0 md:border-r dark:border-slate-800 dark:bg-slate-900">
            {virtualFiles.map((vf) => (
              <li key={vf.path}>
                <button
                  type="button"
                  onClick={() => setSelectedGuideFile(vf.path)}
                  className={`w-full rounded-md px-2.5 py-2 text-left transition-colors ${
                    activePreviewFile?.path === vf.path
                      ? 'bg-white text-blue-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-blue-400 dark:ring-slate-700'
                      : 'text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="truncate font-mono text-xs font-medium">{vf.path}</div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {vf.description}
                  </div>
                </button>
              </li>
            ))}
            <li className="px-2.5 pt-2 text-[11px] font-medium text-slate-400">
              + standalone-project/ ({project.files.length + 1} tệp mã nguồn gốc)
            </li>
          </ul>

          {activePreviewFile && (
            <div className="max-h-96 overflow-auto bg-slate-950 p-4 font-mono text-xs leading-6 text-slate-200">
              <pre className="whitespace-pre-wrap">{activePreviewFile.content}</pre>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
