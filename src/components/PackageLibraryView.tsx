import React, { useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  Folder,
  FolderOpen,
  Globe,
  Link2,
  Lock,
  Pencil,
  Pin,
  Search,
  Send,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  SUPERADMIN_EMAIL,
  type AccessRequestRecord,
  type ClonePackageMetadataUpdate,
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
  onUpdatePackage: (
    packageId: string,
    updates: ClonePackageMetadataUpdate
  ) => Promise<void>;
  onDeletePackage: (packageId: string) => Promise<void>;
  onSubmitAccessRequest: (reason: string) => Promise<void>;
}

type SortOption = 'pinned-newest' | 'newest' | 'title-asc' | 'size-desc';

interface LocalMetaOverride {
  folderOrCategory?: string;
  customNote?: string;
  pinned?: boolean;
}

interface UnifiedLibraryItem {
  id: string;
  title: string;
  description: string;
  sourceUrl: string;
  developerOrDomain: string;
  categoryOrType: string;
  folderOrCategory: string;
  customNote: string;
  pinned: boolean;
  detectedKind: 'web' | 'android';
  outputStack: string;
  moduleSlug: string;
  fileCount: number;
  zipBytes: number;
  ownerEmail: string;
  emailNotified: boolean;
  createdAtMs: number;
  updatedAtMs: number;
  isCloudBacked: boolean;
  localProject?: CloneProject;
}

const STACK_DISPLAY: Record<string, string> = {
  'react-tailwind': 'React + Tailwind',
  'html-tailwind': 'HTML5 + Tailwind',
  'kotlin-compose': 'Kotlin Compose',
  'kotlin-xml': 'Kotlin XML',
};

const FOLDER_SUGGESTIONS = [
  'Web tổng hợp',
  'Android CH Play',
  'SaaS & Landing Page',
  'Thương mại điện tử',
  'Công cụ & Tiện ích',
  'Dự án ưu tiên',
];

const LOCAL_META_STORAGE_KEY = 'repokit_local_library_meta_v1';

function readLocalMetaOverrides(): Record<string, LocalMetaOverride> {
  try {
    const raw = localStorage.getItem(LOCAL_META_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, LocalMetaOverride>) : {};
  } catch {
    return {};
  }
}

function writeLocalMetaOverrides(next: Record<string, LocalMetaOverride>): void {
  try {
    localStorage.setItem(LOCAL_META_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

function parseHostnameSafe(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function deriveLocalDescription(lp?: CloneProject): string {
  if (!lp) return '';
  const candidates = [
    lp.sourceMeta.subtitle,
    lp.extractedData?.rawDescription,
    lp.blueprint?.architectureSummary,
  ];
  for (const c of candidates) {
    const cleaned = (c || '').replace(/\s+/g, ' ').trim();
    if (cleaned) return cleaned.slice(0, 600);
  }
  return '';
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
  onUpdatePackage,
  onDeletePackage,
  onSubmitAccessRequest,
}) => {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'web' | 'android'>('all');
  const [stackFilter, setStackFilter] = useState<string>('all');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('pinned-newest');

  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(null);
  const [busyDownloadId, setBusyDownloadId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editFolder, setEditFolder] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingEditId, setSavingEditId] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pinningId, setPinningId] = useState<string | null>(null);

  const [localMetaMap, setLocalMetaMap] = useState<Record<string, LocalMetaOverride>>(
    () => readLocalMetaOverrides()
  );

  const [requestReason, setRequestReason] = useState('');
  const [sendingRequest, setSendingRequest] = useState(false);
  const [requestNotice, setRequestNotice] = useState<string | null>(null);

  const items = useMemo<UnifiedLibraryItem[]>(() => {
    const byId = new Map<string, UnifiedLibraryItem>();

    for (const bp of backendPackages) {
      const localMatch = localProjects.find((lp) => lp.id === bp.packageId);
      const fallbackDesc = deriveLocalDescription(localMatch);
      const fallbackDomain =
        localMatch?.sourceMeta.developerOrDomain || parseHostnameSafe(bp.sourceUrl);
      const fallbackCategory =
        localMatch?.sourceMeta.categoryOrType ||
        (bp.detectedKind === 'android' ? 'Ứng dụng Android' : 'Ứng dụng Web');
      const defaultFolder =
        bp.detectedKind === 'android' ? 'Android CH Play' : 'Web tổng hợp';

      byId.set(bp.packageId, {
        id: bp.packageId,
        title: bp.title,
        description: (bp.description || '').trim() || fallbackDesc,
        sourceUrl: bp.sourceUrl,
        developerOrDomain: (bp.developerOrDomain || '').trim() || fallbackDomain,
        categoryOrType: (bp.categoryOrType || '').trim() || fallbackCategory,
        folderOrCategory: (bp.folderOrCategory || '').trim() || defaultFolder,
        customNote: (bp.customNote || '').trim(),
        pinned: Boolean(bp.pinned),
        detectedKind: bp.detectedKind,
        outputStack: bp.outputStack,
        moduleSlug: bp.moduleSlug,
        fileCount: bp.fileCount,
        zipBytes: bp.zipBytes,
        ownerEmail: bp.ownerEmail,
        emailNotified: bp.emailNotified,
        createdAtMs: bp.createdAt?.toMillis?.() ?? 0,
        updatedAtMs:
          bp.updatedAt?.toMillis?.() ?? bp.createdAt?.toMillis?.() ?? 0,
        isCloudBacked: true,
        localProject: localMatch,
      });
    }

    for (const lp of localProjects) {
      if (!byId.has(lp.id)) {
        const override = localMetaMap[lp.id] || {};
        const defaultFolder =
          lp.sourceMeta.detectedKind === 'android' ? 'Android CH Play' : 'Web tổng hợp';
        byId.set(lp.id, {
          id: lp.id,
          title: lp.sourceMeta.title,
          description: deriveLocalDescription(lp),
          sourceUrl: lp.sourceMeta.sourceUrl,
          developerOrDomain:
            lp.sourceMeta.developerOrDomain || parseHostnameSafe(lp.sourceMeta.sourceUrl),
          categoryOrType:
            lp.sourceMeta.categoryOrType ||
            (lp.sourceMeta.detectedKind === 'android'
              ? 'Ứng dụng Android'
              : 'Ứng dụng Web'),
          folderOrCategory: (override.folderOrCategory || '').trim() || defaultFolder,
          customNote: (override.customNote || '').trim(),
          pinned: Boolean(override.pinned),
          detectedKind: lp.sourceMeta.detectedKind,
          outputStack: lp.outputStack,
          moduleSlug: lp.integrationModuleSlug,
          fileCount: lp.files.length,
          zipBytes: 0,
          ownerEmail: userEmail || '',
          emailNotified: false,
          createdAtMs: Date.parse(lp.createdAt) || 0,
          updatedAtMs: Date.parse(lp.updatedAt || lp.createdAt) || 0,
          isCloudBacked: false,
          localProject: lp,
        });
      }
    }

    return Array.from(byId.values());
  }, [backendPackages, localProjects, localMetaMap, userEmail]);

  const folderOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.folderOrCategory) set.add(item.folderOrCategory);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [items]);

  const summaryCounts = useMemo(() => {
    let webCount = 0;
    let androidCount = 0;
    let pinnedCount = 0;
    for (const item of items) {
      if (item.detectedKind === 'web') webCount++;
      else androidCount++;
      if (item.pinned) pinnedCount++;
    }
    return { webCount, androidCount, pinnedCount };
  }, [items]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (kindFilter !== 'all' && item.detectedKind !== kindFilter) return false;
      if (stackFilter !== 'all' && item.outputStack !== stackFilter) return false;
      if (folderFilter !== 'all' && item.folderOrCategory !== folderFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.sourceUrl.toLowerCase().includes(q) ||
        item.developerOrDomain.toLowerCase().includes(q) ||
        item.categoryOrType.toLowerCase().includes(q) ||
        item.folderOrCategory.toLowerCase().includes(q) ||
        item.customNote.toLowerCase().includes(q) ||
        item.moduleSlug.toLowerCase().includes(q)
      );
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === 'pinned-newest') {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAtMs - a.createdAtMs;
      }
      if (sortBy === 'newest') {
        return b.createdAtMs - a.createdAtMs;
      }
      if (sortBy === 'title-asc') {
        return a.title.localeCompare(b.title, 'vi');
      }
      if (sortBy === 'size-desc') {
        return b.zipBytes - a.zipBytes || b.fileCount - a.fileCount;
      }
      return 0;
    });
    return sorted;
  }, [items, search, kindFilter, stackFilter, folderFilter, sortBy]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    kindFilter !== 'all' ||
    stackFilter !== 'all' ||
    folderFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setKindFilter('all');
    setStackFilter('all');
    setFolderFilter('all');
  };

  const selectedGuideItem = useMemo(
    () =>
      items.find((i) => i.id === selectedGuideId) || filteredAndSorted[0] || null,
    [items, filteredAndSorted, selectedGuideId]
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
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const startEdit = (item: UnifiedLibraryItem) => {
    setConfirmDeleteId(null);
    setEditError(null);
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditDescription(item.description);
    setEditFolder(item.folderOrCategory);
    setEditNote(item.customNote);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditError(null);
  };

  const saveEdit = async (item: UnifiedLibraryItem) => {
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      setEditError('Tên dự án không được để trống.');
      return;
    }
    setEditError(null);
    setSavingEditId(item.id);
    try {
      const updates: ClonePackageMetadataUpdate = {
        title: trimmedTitle.slice(0, 180),
        description: editDescription.trim().slice(0, 600),
        folderOrCategory: editFolder.trim().slice(0, 80),
        customNote: editNote.trim().slice(0, 500),
      };
      await onUpdatePackage(item.id, updates);

      if (!item.isCloudBacked) {
        const nextMap: Record<string, LocalMetaOverride> = {
          ...localMetaMap,
          [item.id]: {
            ...localMetaMap[item.id],
            folderOrCategory: updates.folderOrCategory,
            customNote: updates.customNote,
          },
        };
        setLocalMetaMap(nextMap);
        writeLocalMetaOverrides(nextMap);
      }
      setEditingId(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Không thể cập nhật thông tin dự án.'
      );
    } finally {
      setSavingEditId(null);
    }
  };

  const handleTogglePin = async (item: UnifiedLibraryItem) => {
    const nextPinned = !item.pinned;
    setPinningId(item.id);
    try {
      await onUpdatePackage(item.id, { pinned: nextPinned });
      if (!item.isCloudBacked) {
        const nextMap: Record<string, LocalMetaOverride> = {
          ...localMetaMap,
          [item.id]: {
            ...localMetaMap[item.id],
            pinned: nextPinned,
          },
        };
        setLocalMetaMap(nextMap);
        writeLocalMetaOverrides(nextMap);
      }
    } finally {
      setPinningId(null);
    }
  };

  const handleConfirmDelete = async (item: UnifiedLibraryItem) => {
    setDeletingId(item.id);
    try {
      await onDeletePackage(item.id);
      if (localMetaMap[item.id]) {
        const nextMap = { ...localMetaMap };
        delete nextMap[item.id];
        setLocalMetaMap(nextMap);
        writeLocalMetaOverrides(nextMap);
      }
      if (selectedGuideId === item.id) setSelectedGuideId(null);
      if (editingId === item.id) setEditingId(null);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingRequest(true);
    try {
      await onSubmitAccessRequest(requestReason);
      setRequestNotice(
        `Đã gửi yêu cầu cấp quyền tải tới Superadmin (${SUPERADMIN_EMAIL}).`
      );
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
                Thư viện dự án đã clone &amp; đóng gói
              </h1>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Tổ chức đầy đủ thông tin mô tả, phân nhóm thư mục, ghi chú quản lý và luôn bảo toàn nguyên vẹn đường dẫn nguồn gốc (
              <span className="font-mono">standalone-project/</span> &amp;{' '}
              <span className="font-mono">src/modules/</span>).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums dark:text-slate-300">
            <div>
              <span className="text-slate-400">Tổng: </span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                {items.length}
              </strong>
            </div>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <div>
              <span className="text-slate-400">Web: </span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                {summaryCounts.webCount}
              </strong>
            </div>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <div>
              <span className="text-slate-400">Android: </span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                {summaryCounts.androidCount}
              </strong>
            </div>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <div>
              <span className="text-slate-400">Quyền tải: </span>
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
              <span>
                Tài khoản {userEmail} chưa được Superadmin cấp phép tải tệp .zip
              </span>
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
            <form
              onSubmit={handleRequestSubmit}
              className="mt-3 flex flex-col gap-2 sm:flex-row"
            >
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

        {/* Search, Filter & Sort Toolbar */}
        <div className="mt-5 space-y-3 border-t border-slate-100 pt-5 dark:border-slate-800">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm theo tên dự án, mô tả, link gốc URL, tên miền, thư mục, ghi chú hoặc slug..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-8 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              role="tablist"
              aria-label="Lọc theo nền tảng"
              className="inline-flex items-center gap-1 self-start rounded-lg bg-slate-100 p-1 dark:bg-slate-900"
            >
              {(
                [
                  { id: 'all', label: `Tất cả (${items.length})` },
                  { id: 'web', label: `Website (${summaryCounts.webCount})` },
                  { id: 'android', label: `Android (${summaryCounts.androidCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={kindFilter === tab.id}
                  onClick={() => setKindFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 ${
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

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="lib-folder-filter">
                Lọc theo thư mục
              </label>
              <select
                id="lib-folder-filter"
                value={folderFilter}
                onChange={(e) => setFolderFilter(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="all">Tất cả thư mục</option>
                {folderOptions.map((folder) => (
                  <option key={folder} value={folder}>
                    Thư mục: {folder}
                  </option>
                ))}
              </select>

              <label className="sr-only" htmlFor="lib-stack-filter">
                Lọc theo công nghệ
              </label>
              <select
                id="lib-stack-filter"
                value={stackFilter}
                onChange={(e) => setStackFilter(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="all">Tất cả công nghệ</option>
                <option value="react-tailwind">React + Tailwind</option>
                <option value="html-tailwind">HTML5 + Tailwind</option>
                <option value="kotlin-compose">Kotlin Compose</option>
                <option value="kotlin-xml">Kotlin XML</option>
              </select>

              <label className="sr-only" htmlFor="lib-sort-select">
                Sắp xếp danh sách
              </label>
              <select
                id="lib-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="pinned-newest">Sắp xếp: Ghim lên đầu &amp; mới nhất</option>
                <option value="newest">Sắp xếp: Mới nhất</option>
                <option value="title-asc">Sắp xếp: Tên A → Z</option>
                <option value="size-desc">Sắp xếp: Dung lượng lớn nhất</option>
              </select>
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums dark:text-slate-400">
              <span>
                Hiển thị {filteredAndSorted.length} / {items.length} dự án
                {summaryCounts.pinnedCount > 0
                  ? ` · ${summaryCounts.pinnedCount} đã ghim`
                  : ''}
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0 dark:text-blue-400"
                >
                  Xóa bộ lọc
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Packages List */}
        {filteredAndSorted.length === 0 ? (
          <div className="mt-6 rounded-lg border border-dashed border-slate-200 p-8 text-center dark:border-slate-800">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {items.length === 0
                ? 'Thư viện chưa có gói nào được đóng gói. Hãy tạo bản clone đầu tiên để tự động lưu vào thư viện.'
                : 'Không có dự án nào phù hợp với từ khóa hoặc bộ lọc hiện tại.'}
            </p>
            {items.length === 0 ? (
              <button
                type="button"
                onClick={onStartNewClone}
                className="mt-3 inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 dark:bg-blue-600"
              >
                Tạo dự án clone mới
              </button>
            ) : (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-3 inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Đặt lại bộ lọc
              </button>
            )}
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {filteredAndSorted.map((item) => {
              const isSelected = selectedGuideItem?.id === item.id;
              const isEditing = editingId === item.id;
              const isConfirmingDelete = confirmDeleteId === item.id;
              const sizeKb =
                item.zipBytes > 0 ? Math.max(1, Math.round(item.zipBytes / 1024)) : null;
              const copyLinkKey = `link-${item.id}`;

              return (
                <div
                  key={item.id}
                  className={`py-4 transition-colors ${
                    isSelected
                      ? 'bg-slate-50/80 -mx-3 px-3 rounded-lg dark:bg-slate-900/40'
                      : ''
                  }`}
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      {/* Row 1: Title, Pin state & Folder label */}
                      <div className="flex flex-wrap items-center gap-2">
                        {item.detectedKind === 'android' ? (
                          <Smartphone className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                        ) : (
                          <Globe className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                        )}

                        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </h2>

                        <button
                          type="button"
                          disabled={pinningId === item.id}
                          onClick={() => void handleTogglePin(item)}
                          title={item.pinned ? 'Bỏ ghim dự án' : 'Ghim lên đầu thư viện'}
                          aria-label={item.pinned ? 'Bỏ ghim dự án' : 'Ghim lên đầu thư viện'}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                            item.pinned
                              ? 'text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/40'
                              : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          <Pin className="h-3 w-3" />
                          <span>{item.pinned ? 'Đã ghim' : 'Ghim'}</span>
                        </button>

                        <span
                          aria-hidden="true"
                          className="text-slate-300 dark:text-slate-700"
                        >
                          ·
                        </span>

                        <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                          <Folder className="h-3 w-3 shrink-0" />
                          <span>{item.folderOrCategory}</span>
                        </span>
                      </div>

                      {/* Row 2: Clear Description */}
                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {item.description ? (
                          item.description
                        ) : (
                          <span className="italic text-slate-400 dark:text-slate-500">
                            Chưa có mô tả chi tiết — bấm &ldquo;Chỉnh sửa&rdquo; để bổ sung mô tả dự án.
                          </span>
                        )}
                      </p>

                      {/* Row 3: Personal Management Note (if present) */}
                      {item.customNote && (
                        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            Ghi chú:
                          </span>{' '}
                          {item.customNote}
                        </p>
                      )}

                      {/* Row 4: Preserved Original Link */}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
                        <span className="inline-flex items-center gap-1 font-medium text-slate-500 whitespace-nowrap shrink-0 dark:text-slate-400">
                          <Link2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                          <span>Link gốc:</span>
                        </span>
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={item.sourceUrl}
                          className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[11px] text-blue-600 hover:underline dark:text-blue-400"
                        >
                          <span className="truncate">{item.sourceUrl}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(copyLinkKey, item.sourceUrl)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 whitespace-nowrap shrink-0 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          {copiedKey === copyLinkKey ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" />
                              <span className="text-emerald-600 dark:text-emerald-400">
                                Đã chép link
                              </span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Sao chép link</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Row 5: Technical & Provenance Metadata (Zero pills, tabular-nums) */}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        <span>
                          {item.detectedKind === 'android' ? 'Android CH Play' : 'Website'}
                        </span>
                        {item.developerOrDomain && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.developerOrDomain}</span>
                          </>
                        )}
                        {item.categoryOrType && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.categoryOrType}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{STACK_DISPLAY[item.outputStack] || item.outputStack}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{item.moduleSlug}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.fileCount} tệp</span>
                        {sizeKb !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{sizeKb} KB</span>
                          </>
                        )}
                        {item.createdAtMs > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Tạo{' '}
                              {new Date(item.createdAtMs).toLocaleDateString('vi-VN')}
                            </span>
                          </>
                        )}
                        {item.updatedAtMs > item.createdAtMs && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Sửa{' '}
                              {new Date(item.updatedAtMs).toLocaleDateString('vi-VN')}
                            </span>
                          </>
                        )}
                        {item.ownerEmail && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{item.ownerEmail}</span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Management Action Controls */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => (isEditing ? cancelEdit() : startEdit(item))}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          isEditing
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>{isEditing ? 'Đóng sửa' : 'Chỉnh sửa'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedGuideId(item.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Hướng dẫn</span>
                      </button>

                      {item.localProject && (
                        <button
                          type="button"
                          onClick={() => onOpenLocalProject(item.id)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          <span>Mở dự án</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={!canDownload || busyDownloadId === item.id}
                        onClick={() => void handleDownload(item)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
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
                          {busyDownloadId === item.id ? 'Đang tải...' : 'Tải (.zip)'}
                        </span>
                      </button>

                      {!isConfirmingDelete ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setConfirmDeleteId(item.id);
                          }}
                          title="Xóa dự án khỏi thư viện"
                          aria-label={`Xóa ${item.title}`}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-red-900/70 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Xóa</span>
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => void handleConfirmDelete(item)}
                            className="inline-flex h-8 items-center rounded-lg bg-red-600 px-2.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            {deletingId === item.id ? 'Đang xóa...' : 'Xác nhận xóa'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            Hủy
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Inline Metadata Editor */}
                  {isEditing && (
                    <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800">
                      <div className="grid gap-3 md:grid-cols-2">
                        <div>
                          <label
                            htmlFor={`edit-title-${item.id}`}
                            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                          >
                            Tên dự án
                          </label>
                          <input
                            id={`edit-title-${item.id}`}
                            type="text"
                            maxLength={180}
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`edit-folder-${item.id}`}
                            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                          >
                            Thư mục / Nhóm phân loại
                          </label>
                          <input
                            id={`edit-folder-${item.id}`}
                            type="text"
                            maxLength={80}
                            list={`folder-presets-${item.id}`}
                            value={editFolder}
                            onChange={(e) => setEditFolder(e.target.value)}
                            placeholder="VD: SaaS & Landing Page, Dự án khách hàng..."
                            className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <datalist id={`folder-presets-${item.id}`}>
                            {Array.from(
                              new Set([...FOLDER_SUGGESTIONS, ...folderOptions])
                            ).map((name) => (
                              <option key={name} value={name} />
                            ))}
                          </datalist>
                        </div>

                        <div className="md:col-span-2">
                          <label
                            htmlFor={`edit-desc-${item.id}`}
                            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                          >
                            Mô tả rõ ràng về dự án (tối đa 600 ký tự)
                          </label>
                          <textarea
                            id={`edit-desc-${item.id}`}
                            rows={2}
                            maxLength={600}
                            value={editDescription}
                            onChange={(e) => setEditDescription(e.target.value)}
                            placeholder="Mô tả chức năng chính, mục tiêu giao diện hoặc điểm cần tái sử dụng..."
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div className="md:col-span-2">
                          <label
                            htmlFor={`edit-note-${item.id}`}
                            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                          >
                            Ghi chú quản lý nội bộ (tối đa 500 ký tự)
                          </label>
                          <input
                            id={`edit-note-${item.id}`}
                            type="text"
                            maxLength={500}
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            placeholder="VD: Đã test responsive, dùng làm template trang chủ..."
                            className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
                          <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <Lock className="h-3 w-3 shrink-0 text-slate-400" />
                            <span className="shrink-0">Link gốc được bảo toàn bất biến:</span>
                            <span className="truncate font-mono text-slate-700 dark:text-slate-300">
                              {item.sourceUrl}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={cancelEdit}
                              className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              Hủy
                            </button>
                            <button
                              type="button"
                              disabled={savingEditId === item.id}
                              onClick={() => void saveEdit(item)}
                              className="inline-flex h-8 items-center rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 dark:bg-blue-600 dark:hover:bg-blue-500"
                            >
                              {savingEditId === item.id ? 'Đang lưu...' : 'Lưu thông tin'}
                            </button>
                          </div>
                        </div>
                      </div>

                      {editError && (
                        <p className="mt-2 text-xs text-red-600 dark:text-red-400">
                          {editError}
                        </p>
                      )}
                    </div>
                  )}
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
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0 dark:text-blue-400"
            >
              <span>Mở link gốc</span>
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
                  Tải tệp{' '}
                  <span className="font-mono">
                    {selectedGuideItem.moduleSlug}-aistudio-package.zip
                  </span>{' '}
                  về máy và giải nén.
                </li>
                <li>
                  Mở thư mục <span className="font-mono">standalone-project/</span> (đã có sẵn{' '}
                  <span className="font-mono">package.json</span>,{' '}
                  <span className="font-mono">metadata.json</span>,{' '}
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
                02. Đẩy từ AI Studio lên GitHub → Cloudflare Workers
              </div>
              <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                <li>
                  Đưa mã nguồn lên GitHub (hoặc dùng nút Sync to GitHub trong AI Studio).
                </li>
                <li>
                  Vào Cloudflare Dashboard →{' '}
                  <strong>Workers &amp; Pages → Connect to Git</strong>.
                </li>
                <li>
                  Build command: <span className="font-mono">npm run build</span> · Deploy:{' '}
                  <span className="font-mono">npx wrangler deploy</span> (Node 22 nhận tự động qua{' '}
                  <span className="font-mono">.node-version</span>).
                </li>
              </ol>
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(
                    'cf-cmd',
                    `npm install\nnpm run build\nnpx wrangler deploy`
                  )
                }
                className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                {copiedKey === 'cf-cmd' ? (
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
                  Chỉ chép thư mục{' '}
                  <span className="font-mono">
                    src/modules/{selectedGuideItem.moduleSlug}/
                  </span>{' '}
                  vào <span className="font-mono">src/</span> của dự án đang viết.
                </li>
                <li>
                  Không ghi đè <span className="font-mono">App.tsx</span>, CSS gốc hay{' '}
                  <span className="font-mono">package.json</span>.
                </li>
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
