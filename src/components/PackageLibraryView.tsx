import React, { useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Lock,
  Search,
  Send,
  Smartphone,
} from 'lucide-react';
import {
  SUPERADMIN_EMAIL,
  type AccessRequestRecord,
  type ClonePackageRecord,
} from '../lib/firebase';
import type { CloneProject } from '../types/clone';

interface PackageLibraryViewProps {
  backendPackages: ClonePackageRecord[];
  localProjects: CloneProject[];
  canDownload: boolean;
  userEmail: string | null;
  myAccessRequest: AccessRequestRecord | null;
  onDownloadPackageById: (packageId: string, moduleSlug: string) => Promise<void>;
  onOpenLocalProject: (projectId: string) => void;
  onStartNewClone: () => void;
  onSubmitAccessRequest: (reason: string) => Promise<void>;
}

interface UnifiedLibraryItem {
  id: string;
  title: string;
  sourceUrl: string;
  detectedKind: 'web' | 'android';
  outputStack: string;
  moduleSlug: string;
  fileCount: number;
  zipBytes: number;
  ownerEmail: string;
  emailNotified: boolean;
  createdAtMs: number;
  localProject?: CloneProject;
}

export const PackageLibraryView: React.FC<PackageLibraryViewProps> = ({
  backendPackages,
  localProjects,
  canDownload,
  userEmail,
  myAccessRequest,
  onDownloadPackageById,
  onOpenLocalProject,
  onStartNewClone,
  onSubmitAccessRequest,
}) => {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'web' | 'android'>('all');
  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(null);
  const [busyDownloadId, setBusyDownloadId] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [sendingRequest, setSendingRequest] = useState(false);
  const [requestNotice, setRequestNotice] = useState<string | null>(null);

  const items = useMemo<UnifiedLibraryItem[]>(() => {
    const byId = new Map<string, UnifiedLibraryItem>();

    for (const bp of backendPackages) {
      const localMatch = localProjects.find((lp) => lp.id === bp.packageId);
      byId.set(bp.packageId, {
        id: bp.packageId,
        title: bp.title,
        sourceUrl: bp.sourceUrl,
        detectedKind: bp.detectedKind,
        outputStack: bp.outputStack,
        moduleSlug: bp.moduleSlug,
        fileCount: bp.fileCount,
        zipBytes: bp.zipBytes,
        ownerEmail: bp.ownerEmail,
        emailNotified: bp.emailNotified,
        createdAtMs: bp.createdAt?.toMillis?.() ?? 0,
        localProject: localMatch,
      });
    }

    for (const lp of localProjects) {
      if (!byId.has(lp.id)) {
        byId.set(lp.id, {
          id: lp.id,
          title: lp.sourceMeta.title,
          sourceUrl: lp.sourceMeta.sourceUrl,
          detectedKind: lp.sourceMeta.detectedKind,
          outputStack: lp.outputStack,
          moduleSlug: lp.integrationModuleSlug,
          fileCount: lp.files.length,
          zipBytes: 0,
          ownerEmail: userEmail || '',
          emailNotified: false,
          createdAtMs: Date.parse(lp.createdAt) || 0,
          localProject: lp,
        });
      }
    }

    return Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [backendPackages, localProjects, userEmail]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchKind = kindFilter === 'all' || item.detectedKind === kindFilter;
      if (!q) return matchKind;
      return (
        matchKind &&
        (item.title.toLowerCase().includes(q) ||
          item.sourceUrl.toLowerCase().includes(q) ||
          item.moduleSlug.toLowerCase().includes(q))
      );
    });
  }, [items, kindFilter, search]);

  const selectedGuideItem = useMemo(
    () => items.find((i) => i.id === selectedGuideId) || filtered[0] || null,
    [items, filtered, selectedGuideId]
  );

  const handleDownload = async (item: UnifiedLibraryItem) => {
    setBusyDownloadId(item.id);
    try {
      await onDownloadPackageById(item.id, item.moduleSlug);
    } finally {
      setBusyDownloadId(null);
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCmd(key);
      setTimeout(() => setCopiedCmd(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingRequest(true);
    try {
      await onSubmitAccessRequest(requestReason);
      setRequestNotice(`Đã gửi yêu cầu cấp quyền tải tới Superadmin (${SUPERADMIN_EMAIL}).`);
      setRequestReason('');
    } finally {
      setSendingRequest(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Library Overview & Controls */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <Archive className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              <h1 className="font-display text-lg font-semibold">
                Thư viện gói dự án đã đóng gói hoàn chỉnh
              </h1>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Tất cả dự án clone đã đóng gói kèm cấu hình chuẩn AI Studio, GitHub và Cloudflare Pages (
              <span className="font-mono">standalone-project/</span> &amp;{' '}
              <span className="font-mono">src/modules/</span>).
            </p>
          </div>

          <div className="flex items-center gap-5 text-xs text-slate-600 tabular-nums dark:text-slate-300">
            <div>
              <span className="text-slate-400">Tổng số gói: </span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                {items.length}
              </strong>
            </div>
            <div>
              <span className="text-slate-400">Trạng thái tải: </span>
              <strong
                className={
                  canDownload
                    ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                    : 'font-semibold text-amber-600 dark:text-amber-400'
                }
              >
                {canDownload ? 'Đã cấp phép' : 'Chưa cấp phép'}
              </strong>
            </div>
          </div>
        </div>

        {/* Access Gate Notice for Unapproved Users */}
        {!canDownload && (
          <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>Tài khoản {userEmail} chưa được Superadmin cấp phép tải tệp .zip</span>
            </div>
            <p className="mt-1 text-xs text-amber-800/90 dark:text-amber-300/90">
              {myAccessRequest?.status === 'pending'
                ? `Yêu cầu của bạn đang chờ Superadmin (${SUPERADMIN_EMAIL}) phê duyệt.`
                : 'Gửi yêu cầu dưới đây để Superadmin mở quyền tải các gói cài đặt về máy.'}
            </p>
            {requestNotice && (
              <p className="mt-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {requestNotice}
              </p>
            )}
            <form onSubmit={handleRequestSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={requestReason}
                onChange={(e) => setRequestReason(e.target.value)}
                placeholder="Ghi chú nhu cầu sử dụng hoặc dự án cần tích hợp..."
                className="h-9 flex-1 rounded-lg border border-amber-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={sendingRequest}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 dark:bg-blue-600"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{sendingRequest ? 'Đang gửi...' : 'Xin quyền tải'}</span>
              </button>
            </form>
          </div>
        )}

        {/* Search & Filter Toolbar */}
        <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên dự án, URL hoặc module slug..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div
            role="tablist"
            aria-label="Lọc loại gói"
            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900"
          >
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'web', label: 'Website' },
                { id: 'android', label: 'Android CH Play' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={kindFilter === tab.id}
                onClick={() => setKindFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  kindFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Packages Table / List */}
        {filtered.length === 0 ? (
          <div className="mt-6 rounded-lg border border-dashed border-slate-200 p-8 text-center dark:border-slate-800">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {items.length === 0
                ? 'Thư viện chưa có gói nào được đóng gói. Hãy tạo bản clone đầu tiên để tự động lưu vào thư viện.'
                : 'Không có gói nào phù hợp bộ lọc tìm kiếm.'}
            </p>
            {items.length === 0 && (
              <button
                type="button"
                onClick={onStartNewClone}
                className="mt-3 inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 dark:bg-blue-600"
              >
                Tạo dự án clone mới
              </button>
            )}
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((item) => {
              const isSelected = selectedGuideItem?.id === item.id;
              const sizeKb = item.zipBytes > 0 ? Math.max(1, Math.round(item.zipBytes / 1024)) : null;
              return (
                <div
                  key={item.id}
                  className={`flex flex-col gap-3 py-3.5 transition-colors lg:flex-row lg:items-center lg:justify-between ${
                    isSelected ? 'bg-slate-50/70 -mx-3 px-3 rounded-lg dark:bg-slate-900/40' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.detectedKind === 'android' ? (
                        <Smartphone className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                      ) : (
                        <Globe className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                      )}
                      <span className="truncate">{item.title}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{item.detectedKind === 'android' ? 'Android CH Play' : 'Website'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px]">{item.moduleSlug}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{item.fileCount} tệp</span>
                      {sizeKb !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{sizeKb} KB</span>
                        </>
                      )}
                      {item.createdAtMs > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {new Date(item.createdAtMs).toLocaleDateString('vi-VN')}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                      {item.sourceUrl}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedGuideId(item.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Hướng dẫn triển khai</span>
                    </button>

                    {item.localProject && (
                      <button
                        type="button"
                        onClick={() => onOpenLocalProject(item.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>Mở dự án</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!canDownload || busyDownloadId === item.id}
                      onClick={() => void handleDownload(item)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                        canDownload
                          ? 'bg-blue-600 hover:bg-blue-700'
                          : 'bg-slate-400 cursor-not-allowed dark:bg-slate-700'
                      }`}
                    >
                      {canDownload ? (
                        <Download className="h-3.5 w-3.5" />
                      ) : (
                        <Lock className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {busyDownloadId === item.id ? 'Đang tải...' : 'Tải gói (.zip)'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Step-by-step AI Studio -> GitHub -> Cloudflare & Publish Guide for Selected Package */}
      {selectedGuideItem && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Hướng dẫn đưa gói “{selectedGuideItem.title}” vào AI Studio → GitHub → Cloudflare
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Tất cả tệp cấu hình (<span className="font-mono">metadata.json</span>,{' '}
                <span className="font-mono">vite.config.ts</span>,{' '}
                <span className="font-mono">wrangler.toml</span>,{' '}
                <span className="font-mono">.node-version</span>) đã được đóng gói sẵn trong thư mục{' '}
                <span className="font-mono">standalone-project/</span>.
              </p>
            </div>
            <a
              href={selectedGuideItem.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              <span>Xem nguồn gốc</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                01. Chuyển vào Google AI Studio &amp; Publish
              </div>
              <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                <li>
                  Tải tệp <span className="font-mono">{selectedGuideItem.moduleSlug}-aistudio-package.zip</span> về máy và giải nén.
                </li>
                <li>
                  Mở thư mục <span className="font-mono">standalone-project/</span> (đã có sẵn{' '}
                  <span className="font-mono">package.json</span>, <span className="font-mono">metadata.json</span>,{' '}
                  <span className="font-mono">vite.config.ts</span>).
                </li>
                <li>
                  Đưa toàn bộ tệp này vào dự án AI Studio mới, kiểm tra bản xem trước rồi bấm{' '}
                  <strong>Publish</strong> ngay trong AI Studio.
                </li>
              </ol>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                02. Đẩy từ AI Studio lên GitHub → Cloudflare Pages
              </div>
              <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                <li>Đưa mã nguồn lên GitHub (hoặc dùng nút Sync to GitHub trong AI Studio).</li>
                <li>
                  Vào Cloudflare Dashboard → <strong>Workers &amp; Pages → Connect to Git</strong>.
                </li>
                <li>
                  Build command: <span className="font-mono">npm run build</span> · Output:{' '}
                  <span className="font-mono">dist</span> (Node 22 nhận tự động qua{' '}
                  <span className="font-mono">.node-version</span>).
                </li>
              </ol>
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(
                    'cf-cmd',
                    `npm install\nnpm run build\nnpx wrangler pages deploy dist --project-name=${selectedGuideItem.moduleSlug}`
                  )
                }
                className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                {copiedCmd === 'cf-cmd' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    <span>Đã chép lệnh Wrangler</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Sao chép lệnh deploy Cloudflare</span>
                  </>
                )}
              </button>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                03. Nhúng vào dự án AI Studio đang có (Không xung đột)
              </div>
              <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                <li>
                  Chỉ chép thư mục <span className="font-mono">src/modules/{selectedGuideItem.moduleSlug}/</span> vào{' '}
                  <span className="font-mono">src/</span> của dự án đang viết.
                </li>
                <li>Không ghi đè <span className="font-mono">App.tsx</span>, CSS gốc hay <span className="font-mono">package.json</span>.</li>
                <li>
                  Dán nội dung tệp <span className="font-mono">AISTUDIO_PROMPT.txt</span> vào chat AI Studio để tự động gắn route/tab.
                </li>
              </ol>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
