import React, { useMemo, useState } from 'react';
import {
  Archive,
  Layers,
  Plus,
  Search,
  Trash2,
  Globe,
  Smartphone,
  X,
} from 'lucide-react';
import type { CloneProject } from '../types/clone';

interface SidebarProps {
  projects: CloneProject[];
  activeProjectId: string | null;
  onSelectProject: (id: string) => void;
  onNewProject: () => void;
  onDeleteProject: (id: string) => void;
  onSelectPreset: (target: string, mode: 'web' | 'android') => void;
  onOpenLibrary: () => void;
  onOpenBlueprintStarter: () => void;
  isLibraryOpen: boolean;
  libraryCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const SAMPLE_PRESETS: Array<{
  label: string;
  target: string;
  mode: 'web' | 'android';
  detail: string;
}> = [
  {
    label: 'Linear App',
    target: 'https://linear.app',
    mode: 'web',
    detail: 'Web SaaS · linear.app',
  },
  {
    label: 'Stripe Docs / Landing',
    target: 'https://stripe.com',
    mode: 'web',
    detail: 'Fintech Web · stripe.com',
  },
  {
    label: 'Duolingo (CH Play)',
    target: 'https://play.google.com/store/apps/details?id=com.duolingo',
    mode: 'android',
    detail: 'Android · com.duolingo',
  },
  {
    label: 'Spotify (CH Play)',
    target: 'com.spotify.music',
    mode: 'android',
    detail: 'Android · com.spotify.music',
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  projects,
  activeProjectId,
  onSelectProject,
  onNewProject,
  onDeleteProject,
  onSelectPreset,
  onOpenLibrary,
  onOpenBlueprintStarter,
  isLibraryOpen,
  libraryCount,
  mobileOpen,
  onCloseMobile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'web' | 'android'>('all');

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      const matchesKind =
        kindFilter === 'all' || p.sourceMeta.detectedKind === kindFilter;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return matchesKind;
      return (
        matchesKind &&
        (p.sourceMeta.title.toLowerCase().includes(q) ||
          p.inputTarget.toLowerCase().includes(q) ||
          p.sourceMeta.developerOrDomain.toLowerCase().includes(q))
      );
    });
  }, [projects, kindFilter, searchQuery]);

  const content = (
    <aside className="flex h-full w-[268px] shrink-0 flex-col border-r border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-100">
          Repokit
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Đóng thanh bên"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-2 p-4">
        <button
          type="button"
          onClick={() => {
            onNewProject();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:bg-blue-600 dark:hover:bg-blue-500"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>Dự án clone mới</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenLibrary();
            onCloseMobile();
          }}
          className={`flex w-full items-center justify-between rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            isLibraryOpen
              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-300'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          <span className="flex items-center gap-2">
            <Archive className="h-3.5 w-3.5 shrink-0" />
            <span>Thư viện gói (.zip)</span>
          </span>
          <span className="font-mono tabular-nums text-[11px] opacity-80">
            {libraryCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenBlueprintStarter();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-blue-500 hover:text-blue-600 whitespace-nowrap shrink-0 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:text-blue-400"
        >
          <span className="flex items-center gap-2">
            <Layers className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            <span>Khung AI Studio + Cloudflare</span>
          </span>
          <span className="font-mono text-[10px] text-slate-400">.zip</span>
        </button>
      </div>

      <div className="px-4 pb-3 space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm dự án đã lưu..."
            aria-label="Tìm dự án đã lưu"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div
          role="tablist"
          aria-label="Lọc loại dự án"
          className="grid grid-cols-3 gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800"
        >
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'web', label: 'Web' },
              { id: 'android', label: 'CH Play' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={kindFilter === tab.id}
              onClick={() => setKindFilter(tab.id)}
              className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                kindFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4">
        <div className="px-2 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          Lịch sử clone ({filteredProjects.length})
        </div>

        {filteredProjects.length === 0 ? (
          <div className="px-2 py-6 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {projects.length === 0
              ? 'Chưa có dự án nào được lưu. Nhập URL hoặc chọn mẫu bên dưới để bắt đầu.'
              : 'Không tìm thấy dự án phù hợp bộ lọc.'}
          </div>
        ) : (
          <ul className="space-y-1">
            {filteredProjects.map((project) => {
              const isActive = project.id === activeProjectId;
              const isAndroid = project.sourceMeta.detectedKind === 'android';
              return (
                <li key={project.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProject(project.id);
                      onCloseMobile();
                    }}
                    className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 pr-8 text-left transition-colors ${
                      isActive
                        ? 'bg-white text-slate-900 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700'
                        : 'text-slate-700 hover:bg-slate-200/50 dark:text-slate-300 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="mt-0.5 shrink-0 text-slate-500 dark:text-slate-400">
                      {isAndroid ? (
                        <Smartphone className="h-3.5 w-3.5" />
                      ) : (
                        <Globe className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium">
                        {project.sourceMeta.title}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{isAndroid ? 'Android' : 'Web'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate font-mono">
                          {project.sourceMeta.packageId ||
                            project.sourceMeta.developerOrDomain}
                        </span>
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteProject(project.id);
                    }}
                    aria-label={`Xóa ${project.sourceMeta.title}`}
                    className="absolute right-1.5 top-2 flex h-7 w-7 items-center justify-center rounded-md text-slate-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-slate-200 p-4 dark:border-slate-800">
        <div className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
          Mẫu thử nhanh
        </div>
        <div className="space-y-1">
          {SAMPLE_PRESETS.map((preset) => (
            <button
              key={preset.target}
              type="button"
              onClick={() => {
                onSelectPreset(preset.target, preset.mode);
                onCloseMobile();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-700 transition-colors hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <span className="truncate font-medium">{preset.label}</span>
              <span className="shrink-0 text-[11px] text-slate-400">
                {preset.mode === 'android' ? 'APK/Play' : 'URL'}
              </span>
            </button>
          ))}
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-full">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
