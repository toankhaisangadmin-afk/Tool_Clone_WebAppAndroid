import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  FileArchive,
  FileCode2,
  GitFork,
  Lock,
  Network,
  PackageCheck,
  Route,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { SUPERADMIN_EMAIL, type AccessRequestRecord } from '../lib/firebase';
import type { CloneProject, IsolationStrategy, PackageLayout } from '../types/clone';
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
  packageLayout: PackageLayout;
  onPackageLayoutChange: (layout: PackageLayout) => void;
  isExporting: boolean;
  onExportPackageZip: () => void;
  canDownload: boolean;
  userEmail: string | null;
  myAccessRequest: AccessRequestRecord | null;
  onSubmitAccessRequest: (reason: string) => Promise<void>;
}

type ReaSubTab = 'overview' | 'graph' | 'sourcemaps';

const SOURCE_MAP_STATUS_LABELS: Record<
  'included' | 'partial' | 'fetch_failed' | 'invalid',
  string
> = {
  included: 'Có mã nguồn gốc',
  partial: 'Chỉ có danh sách đường dẫn',
  fetch_failed: 'Không tải được .map',
  invalid: 'Định dạng không hợp lệ',
};

const EDGE_KIND_LABELS: Record<
  'static_import' | 'dynamic_import' | 'worker_import' | 'require',
  string
> = {
  static_import: 'Static Import',
  dynamic_import: 'Dynamic Import',
  worker_import: 'Worker / SW',
  require: 'CommonJS Require',
};

export const IntegrationPackagePane: React.FC<IntegrationPackagePaneProps> = ({
  project,
  moduleSlug,
  onModuleSlugChange,
  isolationStrategy,
  onIsolationStrategyChange,
  packageLayout,
  onPackageLayoutChange,
  isExporting,
  onExportPackageZip,
  canDownload,
  userEmail,
  myAccessRequest,
  onSubmitAccessRequest,
}) => {
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedReaJson, setCopiedReaJson] = useState(false);
  const [copiedRecoveredFile, setCopiedRecoveredFile] = useState(false);
  const [selectedGuideFile, setSelectedGuideFile] = useState<string>('README.md');
  const [reaTab, setReaTab] = useState<ReaSubTab>('overview');
  const [selectedRecoveredPath, setSelectedRecoveredPath] = useState<string>('');
  const [requestReason, setRequestReason] = useState('');
  const [isSendingRequest, setIsSendingRequest] = useState(false);
  const [requestSentMsg, setRequestSentMsg] = useState<string | null>(null);

  const safeSlug = useMemo(() => sanitizeModuleSlug(moduleSlug), [moduleSlug]);

  const virtualFiles = useMemo(
    () =>
      buildPackageVirtualFiles(project, {
        moduleSlug: safeSlug,
        isolationStrategy,
        packageLayout,
      }),
    [project, safeSlug, isolationStrategy, packageLayout]
  );

  const integrationPrompt = useMemo(
    () =>
      buildIntegrationPrompt(project, {
        moduleSlug: safeSlug,
        isolationStrategy,
        packageLayout,
      }),
    [project, safeSlug, isolationStrategy, packageLayout]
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

  const reaEvidenceJson = useMemo(() => {
    const file = virtualFiles.find((f) => f.path.endsWith('rea-evidence.json'));
    return file?.content || '{}';
  }, [virtualFiles]);

  const evidence = project.extractedData?.extractionEvidence;
  const recoveredSources = evidence?.recoveredSources || [];

  useEffect(() => {
    if (recoveredSources.length > 0) {
      if (!recoveredSources.some((r) => r.path === selectedRecoveredPath)) {
        setSelectedRecoveredPath(recoveredSources[0].path);
      }
    } else {
      setSelectedRecoveredPath('');
    }
  }, [project.id, recoveredSources, selectedRecoveredPath]);

  const activeRecoveredFile = useMemo(
    () =>
      recoveredSources.find((r) => r.path === selectedRecoveredPath) ||
      recoveredSources[0] ||
      null,
    [recoveredSources, selectedRecoveredPath]
  );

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

  const handleCopyReaJson = async () => {
    try {
      await navigator.clipboard.writeText(reaEvidenceJson);
      setCopiedReaJson(true);
      setTimeout(() => setCopiedReaJson(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleCopyRecoveredFile = async () => {
    if (!activeRecoveredFile) return;
    try {
      await navigator.clipboard.writeText(activeRecoveredFile.content);
      setCopiedRecoveredFile(true);
      setTimeout(() => setCopiedRecoveredFile(false), 1800);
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
      setRequestSentMsg(
        `Đã gửi yêu cầu cấp phép tới Superadmin (${SUPERADMIN_EMAIL}).`
      );
      setRequestReason('');
    } finally {
      setIsSendingRequest(false);
    }
  };

  const extracted = project.extractedData;
  const cssVarEntries = Object.entries(evidence?.cssVariables || {});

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
                {isExporting
                  ? 'Đang tải từ Backend...'
                  : `Tải gói từ Backend (${safeSlug}.zip)`}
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

            <form
              onSubmit={handleRequestSubmit}
              className="mt-3 flex flex-col gap-2 sm:flex-row"
            >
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
                <span>
                  {isSendingRequest ? 'Đang gửi...' : 'Gửi yêu cầu cấp phép'}
                </span>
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
              CSS Scope:{' '}
              <span className="font-mono">[data-repokit-scope=&quot;{safeSlug}&quot;]</span> ·
              Storage Prefix:{' '}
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
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>
                {isolationStrategy === 'scoped-native'
                  ? 'Render trực tiếp React DOM trong vùng CSS cô lập [data-repokit-scope].'
                  : 'Cách ly 100% qua EmbedFrame sandbox, không xung đột Tailwind hay Router.'}
              </span>
            </p>
          </div>
        </div>

        {/* ZIP Layout Selector */}
        <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800/80">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Cấu trúc đóng gói tệp .zip (kèm sẵn README.md &amp; CLOUDFLARE_DEPLOY.md)
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {packageLayout === 'aistudio-root'
                  ? 'Giải nén ra là dùng ngay ở thư mục gốc cho Google AI Studio, Local Dev (:3000) và Wrangler Deploy.'
                  : 'Đặt module chống xung đột ở gốc (src/modules/) và toàn bộ khung dự án độc lập trong standalone-project/.'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 shrink-0 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => onPackageLayoutChange('aistudio-root')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  packageLayout === 'aistudio-root'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                AI Studio Root (Trực tiếp)
              </button>
              <button
                type="button"
                onClick={() => onPackageLayoutChange('hybrid-module')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  packageLayout === 'hybrid-module'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Module + Standalone
              </button>
            </div>
          </div>
        </div>

        {/* Ready-to-paste AI Studio Prompt */}
        <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Prompt mẫu để tích hợp vào dự án AI Studio đích
            </span>
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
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
          <pre className="mt-2.5 rounded-lg bg-slate-50 p-3.5 whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-600 dark:bg-slate-900 dark:text-slate-300">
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
              Dữ liệu đã trích xuất từ nguồn (
              <span className="tabular-nums">
                {extracted?.structuredItems?.length || 0}
              </span>{' '}
              mục ·{' '}
              <span className="tabular-nums">
                {extracted?.sections?.length || 0}
              </span>{' '}
              phân khu ·{' '}
              <span className="tabular-nums">
                {extracted?.mediaUrls?.length || 0}
              </span>{' '}
              tài nguyên ảnh)
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {copiedJson ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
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

        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div>
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Danh sách mục dữ liệu trích xuất
            </div>
            {(extracted?.structuredItems || []).length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                Không có mục dữ liệu cấu trúc riêng biệt.
              </p>
            ) : (
              <ul className="mt-2 max-h-64 divide-y divide-slate-100 overflow-y-auto pr-1 dark:divide-slate-800">
                {extracted.structuredItems.map((item, idx) => (
                  <li key={idx} className="py-2.5 first:pt-0">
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

          <div>
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Cấu trúc phân khu & Tài nguyên liên kết
            </div>
            <div className="mt-2 max-h-64 divide-y divide-slate-100 overflow-y-auto pr-1 dark:divide-slate-800">
              {(extracted?.sections || []).map((sec, idx) => (
                <div key={idx} className="py-2.5 first:pt-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {sec.heading}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {sec.summary}
                  </p>
                </div>
              ))}
              {(extracted?.mediaUrls || []).length > 0 && (
                <div className="py-2.5">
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
      </section>

      {/* REA Reverse-Engineering Evidence Inspector */}
      {evidence && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
                <GitFork className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display text-base font-semibold">
                  Bằng chứng phân tích kỹ thuật REA
                </h3>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                <span>
                  {evidence.analysisMode === 'rea-android-metadata'
                    ? 'Siêu dữ liệu Google Play'
                    : 'Phân tích tĩnh bundle Web'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {evidence.scriptsInspected ?? 0}/{evidence.scriptsDetected} script ngoài
                </span>
                <span aria-hidden="true">·</span>
                <span>{evidence.inlineScriptsAnalyzed ?? 0} script nội tuyến</span>
                <span aria-hidden="true">·</span>
                <span>{evidence.stylesheetsInspected} stylesheet</span>
                <span aria-hidden="true">·</span>
                <span>{evidence.sourceMapFilesFound} source-map</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopyReaJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {copiedReaJson ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>
                {copiedReaJson ? 'Đã chép rea-evidence.json' : 'Sao chép rea-evidence.json'}
              </span>
            </button>
          </div>

          {/* Sub-navigation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div
              role="tablist"
              aria-label="Phân khu bằng chứng kỹ thuật REA"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-900"
            >
              <button
                type="button"
                role="tab"
                aria-selected={reaTab === 'overview'}
                onClick={() => setReaTab('overview')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  reaTab === 'overview'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Route className="h-3.5 w-3.5" />
                <span>
                  Tổng quan &amp; Route (
                  <span className="tabular-nums">{evidence.discoveredRoutes.length}</span>)
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={reaTab === 'graph'}
                onClick={() => setReaTab('graph')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  reaTab === 'graph'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Network className="h-3.5 w-3.5" />
                <span>
                  API &amp; Module Graph (
                  <span className="tabular-nums">
                    {(evidence.discoveredEndpoints?.length || 0) +
                      (evidence.moduleEdges?.length || 0)}
                  </span>
                  )
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={reaTab === 'sourcemaps'}
                onClick={() => setReaTab('sourcemaps')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  reaTab === 'sourcemaps'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <FileCode2 className="h-3.5 w-3.5" />
                <span>
                  Source-Map &amp; Mã khôi phục (
                  <span className="tabular-nums">{recoveredSources.length}</span>)
                </span>
              </button>
            </div>

            <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              Import Map: {evidence.hasImportMap ? 'Có' : 'Không'} · Hydration:{' '}
              {evidence.hasHydrationData ? 'Có' : 'Không'}
            </span>
          </div>

          <div className="p-6">
            {reaTab === 'overview' && (
              <div className="space-y-6">
                <div className="grid gap-6 md:grid-cols-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Nhận diện Runtime &amp; Framework (Vendor Fingerprints)
                    </h4>
                    {(evidence.vendorFingerprints?.length || 0) === 0 &&
                    evidence.frameworkHints.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500">
                        Không phát hiện dấu hiệu framework hoặc bundler đặc thù.
                      </p>
                    ) : (
                      <ul className="mt-2 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                        {(evidence.vendorFingerprints &&
                        evidence.vendorFingerprints.length > 0
                          ? evidence.vendorFingerprints
                          : evidence.frameworkHints.map((name) => ({
                              name,
                              detector: 'html-hint',
                              confidence: 'medium' as const,
                              kind: 'vendor_fingerprint' as const,
                            }))
                        ).map((vf, idx) => (
                          <li
                            key={`${vf.name}-${idx}`}
                            className="flex items-center justify-between gap-3 py-2"
                          >
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {vf.name}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {vf.detector} ·{' '}
                              {vf.confidence === 'high' ? 'Tin cậy cao' : 'Trung bình'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Đường dẫn Route đã phát hiện ({evidence.discoveredRoutes.length})
                    </h4>
                    {evidence.discoveredRoutes.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500">
                        Chưa ghi nhận đường dẫn route nội bộ nào ngoài trang gốc.
                      </p>
                    ) : (
                      <ul className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto font-mono text-xs dark:divide-slate-800">
                        {evidence.discoveredRoutes.map((r, idx) => (
                          <li
                            key={`${r}-${idx}`}
                            className="truncate py-1.5 text-slate-700 dark:text-slate-300"
                          >
                            {r}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {cssVarEntries.length > 0 && (
                  <div className="border-t border-slate-100 pt-5 dark:border-slate-800">
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Biến CSS trích xuất từ Stylesheet ({cssVarEntries.length})
                    </h4>
                    <div className="mt-2 max-h-48 overflow-y-auto">
                      <table className="w-full text-left font-mono text-[11px]">
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {cssVarEntries.map(([varName, varVal]) => (
                            <tr key={varName}>
                              <td className="py-1.5 pr-4 font-medium text-slate-800 dark:text-slate-200">
                                {varName}
                              </td>
                              <td className="py-1.5 text-slate-600 dark:text-slate-400">
                                <span className="inline-flex items-center gap-2">
                                  {/^#[0-9a-fA-F]{3,8}$/.test(varVal) && (
                                    <span
                                      className="inline-block h-3 w-3 shrink-0 rounded-xs border border-slate-300 dark:border-slate-700"
                                      style={{ backgroundColor: varVal }}
                                    />
                                  )}
                                  <span>{varVal}</span>
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {evidence.webMcpDeclarations &&
                  evidence.webMcpDeclarations.length > 0 && (
                    <div className="border-t border-slate-100 pt-5 dark:border-slate-800">
                      <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Khai báo WebMCP phát hiện thụ động (Chưa xác thực / Không tin cậy mặc định)
                      </h4>
                      <ul className="mt-2 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                        {evidence.webMcpDeclarations.map((tool, idx) => (
                          <li
                            key={`${tool.name}-${idx}`}
                            className="flex items-center justify-between gap-3 py-1.5"
                          >
                            <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                              {tool.name}
                            </span>
                            <span className="text-[11px] text-amber-700 dark:text-amber-400">
                              {tool.kind === 'declarative' ? 'HTML Form' : 'Imperative JS'} ·
                              Tuyên bố từ trang gốc
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                {evidence.limitations.length > 0 && (
                  <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                    <h4 className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                      Nguồn gốc dữ liệu &amp; giới hạn phân tích (Provenance)
                    </h4>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {evidence.limitations.map((lim, idx) => (
                        <li key={idx}>{lim}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {reaTab === 'graph' && (
              <div className="space-y-6">
                <div>
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    API / RPC / WebSocket Endpoints phát hiện tĩnh (
                    {evidence.discoveredEndpoints?.length || 0})
                  </h4>
                  {!evidence.discoveredEndpoints ||
                  evidence.discoveredEndpoints.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Chưa ghi nhận lệnh gọi fetch, axios, XHR hoặc WebSocket trong phần script đã đọc.
                    </p>
                  ) : (
                    <div className="mt-2 max-h-64 overflow-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="py-2 pr-3 font-medium">Phương thức</th>
                            <th className="py-2 pr-3 font-medium">Endpoint</th>
                            <th className="py-2 pr-3 font-medium">Cơ chế</th>
                            <th className="py-2 font-medium">Script nguồn</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono text-[11px] dark:divide-slate-800">
                          {evidence.discoveredEndpoints.map((ep, idx) => (
                            <tr key={`${ep.value}-${idx}`}>
                              <td className="py-2 pr-3 font-semibold text-blue-700 whitespace-nowrap dark:text-blue-400">
                                {ep.method || 'PATH'}
                              </td>
                              <td className="max-w-xs truncate py-2 pr-3 text-slate-900 dark:text-slate-100">
                                {ep.value}
                              </td>
                              <td className="py-2 pr-3 text-slate-500 whitespace-nowrap dark:text-slate-400">
                                {ep.mechanism}
                              </td>
                              <td className="py-2 text-slate-500 whitespace-nowrap dark:text-slate-400">
                                {ep.sourceScript}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="grid gap-6 border-t border-slate-100 pt-5 md:grid-cols-2 dark:border-slate-800">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Đồ thị Import / Chunk ({evidence.moduleEdges?.length || 0})
                    </h4>
                    {!evidence.moduleEdges || evidence.moduleEdges.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500">
                        Không ghi nhận cạnh import/require tĩnh trong phạm vi quét.
                      </p>
                    ) : (
                      <ul className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto font-mono text-[11px] dark:divide-slate-800">
                        {evidence.moduleEdges.map((edge, idx) => (
                          <li key={`${edge.specifier}-${idx}`} className="py-2">
                            <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                              <span>{EDGE_KIND_LABELS[edge.kind]}</span>
                              <span className="truncate">{edge.from}</span>
                            </div>
                            <div className="mt-0.5 truncate text-slate-900 dark:text-slate-100">
                              {edge.specifier}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Khóa lưu trữ trình duyệt (Storage Keys:{' '}
                      {evidence.storageKeys?.length || 0})
                    </h4>
                    {!evidence.storageKeys || evidence.storageKeys.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500">
                        Không thấy khóa localStorage hoặc sessionStorage tường minh.
                      </p>
                    ) : (
                      <ul className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto font-mono text-[11px] dark:divide-slate-800">
                        {evidence.storageKeys.map((sk, idx) => (
                          <li
                            key={`${sk.key}-${idx}`}
                            className="flex items-center justify-between gap-3 py-2"
                          >
                            <span className="truncate text-slate-900 dark:text-slate-100">
                              {sk.key}
                            </span>
                            <span className="shrink-0 text-slate-500 dark:text-slate-400">
                              {sk.storage} · {sk.operation}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}

            {reaTab === 'sourcemaps' && (
              <div className="space-y-6">
                <div>
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Trạng thái Source-Map (.map) theo từng bundle
                  </h4>
                  {!evidence.sourceMapDetails ||
                  evidence.sourceMapDetails.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Trang đích không công khai tệp source-map nào trong các script đã kiểm tra.
                    </p>
                  ) : (
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="py-2 pr-3 font-medium">Map URL</th>
                            <th className="py-2 pr-3 font-medium">Trạng thái</th>
                            <th className="py-2 pr-3 font-medium text-right">Sources</th>
                            <th className="py-2 pr-3 font-medium text-right">Đã khôi phục</th>
                            <th className="py-2 font-medium">SHA-256</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono text-[11px] dark:divide-slate-800">
                          {evidence.sourceMapDetails.map((sm, idx) => (
                            <tr key={`${sm.mapUrl}-${idx}`}>
                              <td className="max-w-xs truncate py-2 pr-3 text-slate-900 dark:text-slate-100">
                                {sm.mapUrl}
                              </td>
                              <td className="py-2 pr-3 font-sans text-slate-600 whitespace-nowrap dark:text-slate-300">
                                {SOURCE_MAP_STATUS_LABELS[sm.status]}
                              </td>
                              <td className="py-2 pr-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                                {sm.sourcesCount}
                              </td>
                              <td className="py-2 pr-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                                {sm.recoveredFilesCount}
                              </td>
                              <td className="py-2 text-slate-500 dark:text-slate-400">
                                {sm.sha256Prefix || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {recoveredSources.length > 0 ? (
                  <div className="border-t border-slate-100 pt-5 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Mã nguồn gốc khôi phục từ Source-Map ({recoveredSources.length} tệp — lưu kèm trong{' '}
                        <span className="font-mono">recovered-sources/</span>)
                      </h4>
                      {activeRecoveredFile && (
                        <button
                          type="button"
                          onClick={handleCopyRecoveredFile}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {copiedRecoveredFile ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {copiedRecoveredFile ? 'Đã sao chép tệp' : 'Sao chép tệp'}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="mt-3 grid overflow-hidden rounded-lg border border-slate-200 md:grid-cols-[260px_1fr] dark:border-slate-800">
                      <ul className="max-h-80 overflow-y-auto border-b border-slate-200 bg-slate-50 p-2 space-y-1 md:border-b-0 md:border-r dark:border-slate-800 dark:bg-slate-900">
                        {recoveredSources.map((rf) => (
                          <li key={rf.path}>
                            <button
                              type="button"
                              onClick={() => setSelectedRecoveredPath(rf.path)}
                              className={`w-full rounded-md px-2.5 py-2 text-left transition-colors ${
                                activeRecoveredFile?.path === rf.path
                                  ? 'bg-white text-blue-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-blue-400 dark:ring-slate-700'
                                  : 'text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                              }`}
                            >
                              <div className="truncate font-mono text-xs font-medium">
                                {rf.path}
                              </div>
                              <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                                {rf.bytes.toLocaleString('vi-VN')} bytes
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>

                      {activeRecoveredFile && (
                        <div className="max-h-80 overflow-auto bg-slate-950 p-4 font-mono text-xs leading-6 text-slate-200">
                          <pre className="whitespace-pre-wrap">
                            {activeRecoveredFile.content}
                          </pre>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  evidence.recoveredSourcePaths.length > 0 && (
                    <div className="border-t border-slate-100 pt-5 dark:border-slate-800">
                      <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Danh sách đường dẫn module gốc ({evidence.recoveredSourcePaths.length})
                      </h4>
                      <ul className="mt-2 max-h-48 divide-y divide-slate-100 overflow-y-auto font-mono text-[11px] text-slate-600 dark:divide-slate-800 dark:text-slate-400">
                        {evidence.recoveredSourcePaths.map((p, idx) => (
                          <li key={`${p}-${idx}`} className="truncate py-1.5">
                            {p}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                )}
              </div>
            )}
          </div>
        </section>
      )}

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
            {virtualFiles.length + project.files.length + 1 + recoveredSources.length} tệp trong gói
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
              {packageLayout === 'aistudio-root'
                ? `+ Mã nguồn gốc & Cloudflare D1/R2/KV trực tiếp tại root (${project.files.length} tệp)`
                : `+ standalone-project/ (${project.files.length} tệp mã nguồn + Cloudflare Blueprint)`}
            </li>
            {recoveredSources.length > 0 && (
              <li className="px-2.5 pb-1 text-[11px] font-medium text-slate-400">
                + recovered-sources/ ({recoveredSources.length} tệp khôi phục)
              </li>
            )}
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
