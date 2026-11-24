import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Code2,
  Download,
  Eye,
  Globe,
  Layers,
  Menu,
  Moon,
  PackageCheck,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { BlueprintPane } from './components/BlueprintPane';
import { CodeExplorer } from './components/CodeExplorer';
import { IntegrationPackagePane } from './components/IntegrationPackagePane';
import { PreviewPane } from './components/PreviewPane';
import { Sidebar } from './components/Sidebar';
import { SourceMetaStrip } from './components/SourceMetaStrip';
import { inferTargetKind, TargetInputBar } from './components/TargetInputBar';
import {
  generateIntegrationZipBlob,
  sanitizeModuleSlug,
} from './utils/zipPackager';
import type {
  CloneProject,
  IsolationStrategy,
  OutputStack,
  TargetMode,
} from './types/clone';

const STORAGE_KEY = 'repokit_saved_clones_v1';
const THEME_STORAGE_KEY = 'repokit_theme_v1';

const STACK_LABELS: Record<OutputStack, string> = {
  'react-tailwind': 'React + Tailwind (Vite)',
  'html-tailwind': 'HTML5 + Tailwind CSS',
  'kotlin-compose': 'Kotlin + Jetpack Compose',
  'kotlin-xml': 'Kotlin + XML Views',
};

type WorkspaceTab = 'preview' | 'code' | 'blueprint' | 'package';

export default function App() {
  const [projects, setProjects] = useState<CloneProject[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as CloneProject[]) : [];
    } catch {
      return [];
    }
  });

  const [activeProjectId, setActiveProjectId] = useState<string | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as CloneProject[]) : [];
      return parsed[0]?.id || null;
    } catch {
      return null;
    }
  });

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [target, setTarget] = useState('');
  const [mode, setMode] = useState<TargetMode>('auto');
  const [outputStack, setOutputStack] = useState<OutputStack>('react-tailwind');
  const [customNotes, setCustomNotes] = useState('');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('preview');

  const [isCloning, setIsCloning] = useState(false);
  const [progressStep, setProgressStep] = useState('');
  const [isRefining, setIsRefining] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [moduleSlug, setModuleSlug] = useState('cloned-module');
  const [isolationStrategy, setIsolationStrategy] =
    useState<IsolationStrategy>('hybrid-safe');

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    } catch {
      // Ignore quota exceeded
    }
  }, [projects]);

  // Keep outputStack aligned with inferred kind when user switches mode or types Play Store link
  useEffect(() => {
    const kind = inferTargetKind(target, mode);
    if (
      kind === 'android' &&
      outputStack !== 'kotlin-compose' &&
      outputStack !== 'kotlin-xml'
    ) {
      setOutputStack('kotlin-compose');
    } else if (
      kind === 'web' &&
      outputStack !== 'react-tailwind' &&
      outputStack !== 'html-tailwind'
    ) {
      setOutputStack('react-tailwind');
    }
  }, [target, mode, outputStack]);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) || null;

  useEffect(() => {
    if (activeProject) {
      setModuleSlug(
        activeProject.integrationModuleSlug ||
          sanitizeModuleSlug(
            activeProject.sourceMeta.packageId || activeProject.sourceMeta.title
          )
      );
    }
  }, [activeProject?.id]);

  const runClone = async (
    targetToClone: string,
    targetMode: TargetMode,
    stack: OutputStack,
    notes: string
  ) => {
    setErrorMessage(null);
    setIsCloning(true);
    setProgressStep('Đang thu thập cấu trúc từ liên kết nguồn...');

    const stepTimer = window.setTimeout(() => {
      setProgressStep('Đang phân tích thiết kế & tổng hợp mã nguồn...');
    }, 2800);

    try {
      const response = await fetch('/api/clone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target: targetToClone,
          mode: targetMode,
          outputStack: stack,
          customNotes: notes,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Không thể clone dự án này.');
      }

      const newProject = data.project as CloneProject;
      setProjects((prev) => [newProject, ...prev]);
      setActiveProjectId(newProject.id);
      setActiveTab('preview');
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Đã xảy ra lỗi không xác định khi clone dự án.'
      );
    } finally {
      window.clearTimeout(stepTimer);
      setIsCloning(false);
      setProgressStep('');
    }
  };

  const handleCloneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target.trim() || isCloning) return;
    await runClone(target.trim(), mode, outputStack, customNotes);
  };

  const handleSelectPreset = (presetTarget: string, presetMode: 'web' | 'android') => {
    const nextStack: OutputStack =
      presetMode === 'android' ? 'kotlin-compose' : 'react-tailwind';
    setTarget(presetTarget);
    setMode(presetMode);
    setOutputStack(nextStack);
    void runClone(presetTarget, presetMode, nextStack, '');
  };

  const handleSelectProject = (id: string) => {
    const found = projects.find((p) => p.id === id);
    if (!found) return;
    setActiveProjectId(id);
    setTarget(found.inputTarget);
    setMode(found.sourceMeta.detectedKind);
    setOutputStack(found.outputStack);
    setErrorMessage(null);
  };

  const handleNewProject = () => {
    setActiveProjectId(null);
    setTarget('');
    setCustomNotes('');
    setMode('auto');
    setOutputStack('react-tailwind');
    setErrorMessage(null);
  };

  const handleDeleteProject = (id: string) => {
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (activeProjectId === id) {
        setActiveProjectId(next[0]?.id || null);
      }
      return next;
    });
  };

  const handleRefine = async (instruction: string) => {
    if (!activeProject || isRefining) return;
    setErrorMessage(null);
    setIsRefining(true);
    try {
      const response = await fetch('/api/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: activeProject,
          instruction,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Không thể cập nhật dự án clone.');
      }
      const updated = data.project as CloneProject;
      setProjects((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p))
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Lỗi khi cập nhật bản clone.'
      );
    } finally {
      setIsRefining(false);
    }
  };

  const handleUpdateFile = (filePath: string, newContent: string) => {
    if (!activeProject) return;
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeProject.id) return p;
        const nextFiles = p.files.map((f) =>
          f.path === filePath ? { ...f, content: newContent } : f
        );
        const shouldSyncPreview =
          filePath.toLowerCase() === 'index.html' &&
          p.outputStack === 'html-tailwind';
        return {
          ...p,
          updatedAt: new Date().toISOString(),
          files: nextFiles,
          previewHtml: shouldSyncPreview ? newContent : p.previewHtml,
        };
      })
    );
  };

  const handleExportZip = async () => {
    if (!activeProject || isExporting) return;
    setIsExporting(true);
    try {
      const { blob, filename } = await generateIntegrationZipBlob(activeProject, {
        moduleSlug,
        isolationStrategy,
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={handleSelectProject}
        onNewProject={handleNewProject}
        onDeleteProject={handleDeleteProject}
        onSelectPreset={handleSelectPreset}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Mở danh sách dự án"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              <Menu className="h-4 w-4" />
            </button>

            <nav
              aria-label="Đường dẫn vị trí"
              className="flex min-w-0 items-center gap-2 text-xs text-slate-500 dark:text-slate-400"
            >
              <span className="whitespace-nowrap shrink-0">
                Không gian làm việc
              </span>
              <span aria-hidden="true">/</span>
              <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                {activeProject ? activeProject.sourceMeta.title : 'Dự án clone mới'}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {activeProject && (
              <button
                type="button"
                onClick={handleExportZip}
                disabled={isExporting}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {isExporting ? 'Đang đóng gói...' : 'Tải gói cài đặt (.zip)'}
                </span>
              </button>
            )}
          </div>
        </header>

        {/* Target Input Bar */}
        <TargetInputBar
          target={target}
          onTargetChange={setTarget}
          mode={mode}
          onModeChange={setMode}
          outputStack={outputStack}
          onOutputStackChange={setOutputStack}
          customNotes={customNotes}
          onCustomNotesChange={setCustomNotes}
          isCloning={isCloning}
          progressStep={progressStep}
          onSubmit={handleCloneSubmit}
        />

        {/* Scrollable Content Viewport */}
        <main className="flex-1 overflow-y-auto">
          {errorMessage && (
            <div className="mx-auto mt-4 max-w-6xl px-4 sm:px-6">
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  <div>
                    <p className="font-semibold">Không thể hoàn tất quá trình clone</p>
                    <p className="mt-0.5 leading-relaxed">{errorMessage}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMessage(null)}
                  aria-label="Đóng thông báo lỗi"
                  className="rounded p-1 text-red-600 hover:bg-red-100 dark:text-red-400 dark:hover:bg-red-900/40"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {isCloning ? (
            <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center gap-3.5">
                  <div className="h-10 w-10 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
                  <div className="space-y-2">
                    <div className="h-4 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3 w-72 animate-pulse rounded bg-slate-100 dark:bg-slate-800/60" />
                  </div>
                </div>
                <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  {progressStep || 'Đang xử lý...'}
                </span>
              </div>

              <div className="h-[540px] animate-pulse rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="h-8 w-1/3 rounded bg-slate-100 dark:bg-slate-800" />
                <div className="mt-6 grid gap-4 md:grid-cols-3">
                  <div className="h-32 rounded-lg bg-slate-100 dark:bg-slate-800" />
                  <div className="h-32 rounded-lg bg-slate-100 dark:bg-slate-800" />
                  <div className="h-32 rounded-lg bg-slate-100 dark:bg-slate-800" />
                </div>
                <div className="mt-6 h-64 rounded-lg bg-slate-100 dark:bg-slate-800" />
              </div>
            </div>
          ) : activeProject ? (
            <div>
              <SourceMetaStrip
                meta={activeProject.sourceMeta}
                outputStackLabel={STACK_LABELS[activeProject.outputStack]}
              />

              <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
                {/* Workspace Sub-Navigation Tabs */}
                <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3 dark:border-slate-800">
                  <div
                    role="tablist"
                    aria-label="Chế độ xem dự án"
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-900"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'preview'}
                      onClick={() => setActiveTab('preview')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        activeTab === 'preview'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Xem trước trực tiếp</span>
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'code'}
                      onClick={() => setActiveTab('code')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        activeTab === 'code'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      <span>
                        Mã nguồn (<span className="tabular-nums">{activeProject.files.length}</span>)
                      </span>
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'blueprint'}
                      onClick={() => setActiveTab('blueprint')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        activeTab === 'blueprint'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      <span>Kiến trúc & Hướng dẫn</span>
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'package'}
                      onClick={() => setActiveTab('package')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        activeTab === 'package'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      <PackageCheck className="h-3.5 w-3.5" />
                      <span>Dữ liệu & Gói AI Studio</span>
                    </button>
                  </div>

                  <div className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    Cập nhật lúc{' '}
                    {new Date(activeProject.updatedAt).toLocaleTimeString('vi-VN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>

                {activeTab === 'preview' && (
                  <PreviewPane
                    title={activeProject.sourceMeta.title}
                    detectedKind={activeProject.sourceMeta.detectedKind}
                    previewHtml={activeProject.previewHtml}
                    isRefining={isRefining}
                    onRefine={handleRefine}
                  />
                )}

                {activeTab === 'code' && (
                  <CodeExplorer
                    files={activeProject.files}
                    onUpdateFile={handleUpdateFile}
                  />
                )}

                {activeTab === 'blueprint' && (
                  <BlueprintPane
                    blueprint={activeProject.blueprint}
                    detectedKind={activeProject.sourceMeta.detectedKind}
                  />
                )}

                {activeTab === 'package' && (
                  <IntegrationPackagePane
                    project={activeProject}
                    moduleSlug={moduleSlug}
                    onModuleSlugChange={setModuleSlug}
                    isolationStrategy={isolationStrategy}
                    onIsolationStrategyChange={setIsolationStrategy}
                    isExporting={isExporting}
                    onExportPackageZip={handleExportZip}
                  />
                )}
              </div>
            </div>
          ) : (
            /* Empty State */
            <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
              <div className="max-w-2xl">
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance dark:text-slate-100">
                  Phân tích và tái tạo dự án Web hoặc ứng dụng Android từ CH Play
                </h1>
                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Dán đường dẫn website bất kỳ hoặc link ứng dụng trên Google Play (hoặc Package ID như{' '}
                  <code className="rounded bg-slate-200/70 px-1.5 py-0.5 text-xs text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                    com.duolingo
                  </code>
                  ). Hệ thống sẽ trích xuất cấu trúc giao diện, bảng màu, luồng màn hình và sinh trọn bộ mã nguồn kèm bản xem trước tương tác.
                </p>
              </div>

              <div className="mt-8 grid gap-6 md:grid-cols-2">
                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <div>
                    <div className="flex items-center gap-2.5 text-slate-900 dark:text-slate-100">
                      <Globe className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                      <h2 className="font-display text-base font-semibold">
                        01. Clone Dự án Web qua URL
                      </h2>
                    </div>
                    <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Thu thập HTML, thanh điều hướng, bảng màu, font chữ và các khối nội dung từ website gốc để dựng lại thành dự án React + Tailwind (Vite) hoặc HTML5 + Tailwind hoàn chỉnh.
                    </p>
                  </div>

                  <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Thử nhanh với trang web mẫu:
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectPreset('https://linear.app', 'web')}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:border-blue-600 hover:text-blue-600 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      >
                        Clone linear.app
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectPreset('https://stripe.com', 'web')}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:border-blue-600 hover:text-blue-600 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      >
                        Clone stripe.com
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <div>
                    <div className="flex items-center gap-2.5 text-slate-900 dark:text-slate-100">
                      <Smartphone className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                      <h2 className="font-display text-base font-semibold">
                        02. Clone App Android từ CH Play
                      </h2>
                    </div>
                    <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Đọc thông tin ứng dụng trên Google Play Store, dựng lại mã nguồn Android Studio (Kotlin + Jetpack Compose hoặc XML Views) kèm mô phỏng màn hình điện thoại tương tác ngay trên trình duyệt.
                    </p>
                  </div>

                  <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Thử nhanh với ứng dụng CH Play:
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectPreset(
                            'https://play.google.com/store/apps/details?id=com.duolingo',
                            'android'
                          )
                        }
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:border-blue-600 hover:text-blue-600 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      >
                        Clone Duolingo (com.duolingo)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectPreset('com.spotify.music', 'android')
                        }
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:border-blue-600 hover:text-blue-600 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      >
                        Clone Spotify (com.spotify.music)
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
