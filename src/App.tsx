import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  Download,
  Eye,
  Globe,
  Layers,
  Lock,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  ShieldCheck,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { BlueprintPane } from './components/BlueprintPane';
import { CodeExplorer } from './components/CodeExplorer';
import { IntegrationPackagePane } from './components/IntegrationPackagePane';
import { PackageLibraryView } from './components/PackageLibraryView';
import { PreviewPane } from './components/PreviewPane';
import { Sidebar } from './components/Sidebar';
import { SourceMetaStrip } from './components/SourceMetaStrip';
import { SuperadminPanel } from './components/SuperadminPanel';
import { inferTargetKind, TargetInputBar } from './components/TargetInputBar';
import {
  auth,
  deleteClonePackageRecord,
  isSuperAdminUser,
  recordClonePackageAndNotify,
  signInWithGmail,
  signOutGmail,
  submitDownloadAccessRequest,
  subscribeAdminNotifications,
  subscribeAllAccessRequests,
  subscribeAllDownloadGrants,
  subscribeBackendPackages,
  subscribeMyAccessRequest,
  subscribeMyDownloadGrant,
  SUPERADMIN_EMAIL,
  updateClonePackageDetails,
  type AccessRequestRecord,
  type AdminNotificationRecord,
  type ClonePackageMetadataUpdate,
  type ClonePackageRecord,
  type DownloadGrantRecord,
} from './lib/firebase';
import {
  buildCloudflareBlueprintProject,
  downloadProtectedPackageFromBackend,
  sanitizeModuleSlug,
} from './utils/zipPackager';
import type {
  CloneProject,
  IsolationStrategy,
  OutputStack,
  PackageLayout,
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

const GoogleGIcon: React.FC = () => (
  <svg viewBox="0 0 48 48" className="h-4 w-4 shrink-0" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [showAdminView, setShowAdminView] = useState(false);
  const [showLibraryView, setShowLibraryView] = useState(false);

  const [myGrant, setMyGrant] = useState<DownloadGrantRecord | null>(null);
  const [myAccessRequest, setMyAccessRequest] = useState<AccessRequestRecord | null>(null);
  const [allGrants, setAllGrants] = useState<DownloadGrantRecord[]>([]);
  const [allRequests, setAllRequests] = useState<AccessRequestRecord[]>([]);
  const [adminNotifications, setAdminNotifications] = useState<AdminNotificationRecord[]>([]);
  const [backendPackages, setBackendPackages] = useState<ClonePackageRecord[]>([]);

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
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [moduleSlug, setModuleSlug] = useState('cloned-module');
  const [isolationStrategy, setIsolationStrategy] =
    useState<IsolationStrategy>('hybrid-safe');
  const [packageLayout, setPackageLayout] =
    useState<PackageLayout>('hybrid-module');

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
      if (!user) {
        setShowAdminView(false);
        setShowLibraryView(false);
        setMyGrant(null);
        setMyAccessRequest(null);
        setAllGrants([]);
        setAllRequests([]);
        setAdminNotifications([]);
        setBackendPackages([]);
      }
    });
    return () => unsub();
  }, []);

  const isSuperAdmin = isSuperAdminUser(currentUser);
  const canDownload = Boolean(
    currentUser &&
      currentUser.emailVerified &&
      (isSuperAdmin || (myGrant?.active === true))
  );

  // Firestore subscriptions gated strictly on authenticated user
  useEffect(() => {
    if (!authReady || !currentUser || !currentUser.email) return;

    const unsubs: Array<() => void> = [];
    unsubs.push(subscribeBackendPackages(currentUser, setBackendPackages));

    if (!isSuperAdmin) {
      unsubs.push(subscribeMyDownloadGrant(currentUser.email, setMyGrant));
      unsubs.push(subscribeMyAccessRequest(currentUser.uid, setMyAccessRequest));
    } else {
      unsubs.push(subscribeAllDownloadGrants(setAllGrants));
      unsubs.push(subscribeAllAccessRequests(setAllRequests));
      unsubs.push(subscribeAdminNotifications(setAdminNotifications));
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, currentUser, isSuperAdmin]);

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
      setPackageLayout(
        activeProject.defaultPackageLayout ||
          (activeProject.id.startsWith('cf_blueprint_')
            ? 'aistudio-root'
            : 'hybrid-module')
      );
    }
  }, [activeProject?.id]);

  const handleGmailSignIn = async () => {
    setErrorMessage(null);
    setIsSigningIn(true);
    try {
      await signInWithGmail();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể đăng nhập bằng Gmail.'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGmail();
    setShowAdminView(false);
  };

  const runClone = async (
    targetToClone: string,
    targetMode: TargetMode,
    stack: OutputStack,
    notes: string
  ) => {
    if (!currentUser) {
      setErrorMessage('Vui lòng đăng nhập bằng Gmail trước khi thực hiện clone.');
      return;
    }

    setErrorMessage(null);
    setStatusBanner(null);
    setShowAdminView(false);
    setShowLibraryView(false);
    setIsCloning(true);
    setProgressStep('Đang thu thập cấu trúc & dữ liệu từ nguồn...');

    const stepTimer = window.setTimeout(() => {
      setProgressStep('Đang đóng gói module trên Backend & gửi báo cáo...');
    }, 3000);

    try {
      const idToken = await currentUser.getIdToken();
      const response = await fetch('/api/clone', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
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
      const zipBytes = Number(data.backendPackage?.zipBytes || 0);
      const emailNotification = data.emailNotification as {
        status?: 'sent' | 'inbox-only' | 'failed';
        detail?: string;
      } | undefined;

      await recordClonePackageAndNotify({
        user: currentUser,
        project: newProject,
        zipBytes,
        emailStatus: emailNotification?.status || 'inbox-only',
        emailDetail:
          emailNotification?.detail ||
          `Gói đã hoàn tất và thông báo về ${SUPERADMIN_EMAIL}.`,
      });

      setProjects((prev) => [newProject, ...prev]);
      setActiveProjectId(newProject.id);
      setActiveTab('preview');
      setStatusBanner(
        emailNotification?.detail ||
          `Đã đóng gói hoàn chỉnh trên backend và báo về email Superadmin (${SUPERADMIN_EMAIL}).`
      );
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
    setShowAdminView(false);
    setShowLibraryView(false);
    setActiveProjectId(id);
    setTarget(found.inputTarget);
    setMode(found.sourceMeta.detectedKind);
    setOutputStack(found.outputStack);
    setErrorMessage(null);
  };

  const handleNewProject = () => {
    setShowAdminView(false);
    setShowLibraryView(false);
    setActiveProjectId(null);
    setTarget('');
    setCustomNotes('');
    setMode('auto');
    setOutputStack('react-tailwind');
    setErrorMessage(null);
  };

  const handleOpenLibrary = () => {
    setShowAdminView(false);
    setShowLibraryView(true);
    setErrorMessage(null);
  };

  const handleOpenBlueprintStarter = (initialTab: WorkspaceTab = 'package') => {
    const starter = buildCloudflareBlueprintProject({
      superadminEmail: SUPERADMIN_EMAIL,
    });
    setProjects((prev) => [starter, ...prev.filter((p) => p.id !== starter.id)]);
    setActiveProjectId(starter.id);
    setModuleSlug(starter.integrationModuleSlug);
    setPackageLayout('aistudio-root');
    setShowAdminView(false);
    setShowLibraryView(false);
    setActiveTab(initialTab);
    setErrorMessage(null);
    setStatusBanner(
      'Đã tạo sẵn gói khung AI Studio + Cloudflare Full-Stack (kèm README.md, CLOUDFLARE_DEPLOY.md, AI_STUDIO_BLUEPRINT.md).'
    );
  };

  const handleDownloadBlueprintStarter = async () => {
    if (isExporting) return;
    const starter = buildCloudflareBlueprintProject({
      superadminEmail: SUPERADMIN_EMAIL,
    });
    setProjects((prev) => [starter, ...prev.filter((p) => p.id !== starter.id)]);
    setActiveProjectId(starter.id);
    setModuleSlug(starter.integrationModuleSlug);
    setPackageLayout('aistudio-root');
    setShowAdminView(false);
    setShowLibraryView(false);
    setActiveTab('package');

    if (!currentUser) {
      setErrorMessage('Vui lòng đăng nhập Gmail trước khi tải gói cài đặt.');
      return;
    }
    if (!canDownload) {
      setErrorMessage(
        `Tài khoản ${currentUser.email} chưa được Superadmin (${SUPERADMIN_EMAIL}) cấp phép tải gói cài đặt.`
      );
      return;
    }

    setErrorMessage(null);
    setIsExporting(true);
    try {
      const idToken = await currentUser.getIdToken();
      const { blob, filename } = await downloadProtectedPackageFromBackend({
        idToken,
        project: starter,
        moduleSlug: starter.integrationModuleSlug,
        isolationStrategy: 'hybrid-safe',
        packageLayout: 'aistudio-root',
      });
      triggerBlobDownload(blob, filename);
      setStatusBanner(
        `Đã tải xuống ${filename} chứa đầy đủ README.md, CLOUDFLARE_DEPLOY.md, AI_STUDIO_BLUEPRINT.md và mã nguồn Cloudflare Full-Stack.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Không thể tải gói khung AI Studio + Cloudflare.'
      );
    } finally {
      setIsExporting(false);
    }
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

  const handleUpdateLibraryPackage = async (
    packageId: string,
    updates: ClonePackageMetadataUpdate
  ) => {
    setErrorMessage(null);
    const hasBackendRecord = backendPackages.some((b) => b.packageId === packageId);
    if (hasBackendRecord) {
      await updateClonePackageDetails(packageId, updates);
    }
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== packageId) return p;
        return {
          ...p,
          updatedAt: new Date().toISOString(),
          sourceMeta: {
            ...p.sourceMeta,
            title:
              updates.title && updates.title.trim()
                ? updates.title.trim()
                : p.sourceMeta.title,
            subtitle:
              updates.description !== undefined
                ? updates.description.trim()
                : p.sourceMeta.subtitle,
          },
        };
      })
    );
  };

  const handleDeleteLibraryPackage = async (packageId: string) => {
    setErrorMessage(null);
    const hasBackendRecord = backendPackages.some((b) => b.packageId === packageId);
    if (hasBackendRecord) {
      await deleteClonePackageRecord(packageId);
    }
    handleDeleteProject(packageId);
  };

  const handleRefine = async (instruction: string) => {
    if (!activeProject || isRefining || !currentUser) return;
    setErrorMessage(null);
    setIsRefining(true);
    try {
      const idToken = await currentUser.getIdToken();
      const response = await fetch('/api/refine', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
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

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportZip = async () => {
    if (!activeProject || isExporting || !currentUser) return;
    if (!canDownload) {
      setShowAdminView(false);
      setActiveTab('package');
      setErrorMessage(
        `Tài khoản ${currentUser.email} chưa được Superadmin (${SUPERADMIN_EMAIL}) cấp phép tải gói cài đặt.`
      );
      return;
    }

    setErrorMessage(null);
    setIsExporting(true);
    try {
      const idToken = await currentUser.getIdToken();
      const { blob, filename } = await downloadProtectedPackageFromBackend({
        idToken,
        project: activeProject,
        moduleSlug,
        isolationStrategy,
        packageLayout,
      });
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Không thể tải gói cài đặt từ backend.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadBackendPackageById = async (packageId: string, slug: string) => {
    if (!currentUser) return;
    setErrorMessage(null);
    try {
      const idToken = await currentUser.getIdToken();
      const localMatch = projects.find((p) => p.id === packageId);
      if (localMatch) {
        const { blob, filename } = await downloadProtectedPackageFromBackend({
          idToken,
          project: localMatch,
          moduleSlug: slug,
          isolationStrategy,
          packageLayout:
            localMatch.defaultPackageLayout ||
            (localMatch.id.startsWith('cf_blueprint_')
              ? 'aistudio-root'
              : 'hybrid-module'),
        });
        triggerBlobDownload(blob, filename);
        return;
      }

      const res = await fetch(`/api/packages/${encodeURIComponent(packageId)}/download`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Không tìm thấy tệp gói trên máy chủ hiện tại.');
      }
      const blob = await res.blob();
      triggerBlobDownload(blob, `${slug}-aistudio-package.zip`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể tải gói từ backend.'
      );
    }
  };

  const unreadAlertsCount = adminNotifications.filter((n) => !n.read).length;

  // Loading auth state
  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-xs text-slate-500 dark:bg-slate-950 dark:text-slate-400">
        Đang khởi tạo phiên làm việc...
      </div>
    );
  }

  // Gmail Sign-In Screen
  if (!currentUser) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-12 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Repokit
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-slate-900 text-balance dark:text-slate-100">
            Đăng nhập bằng Gmail để bắt đầu
          </h1>
          <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Mọi gói cài đặt clone được đóng gói an toàn trên máy chủ backend và báo cáo về Superadmin ({SUPERADMIN_EMAIL}). Chỉ các tài khoản Gmail được Superadmin cấp phép mới có thể tải gói cài đặt về máy.
          </p>

          {errorMessage && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMessage}
            </div>
          )}

          <button
            type="button"
            onClick={handleGmailSignIn}
            disabled={isSigningIn}
            className="mt-6 flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <GoogleGIcon />
            <span>{isSigningIn ? 'Đang kết nối Gmail...' : 'Đăng nhập bằng Gmail'}</span>
          </button>

          <div className="mt-5 border-t border-slate-100 pt-4 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Superadmin mặc định: <span className="font-mono text-slate-700 dark:text-slate-300">{SUPERADMIN_EMAIL}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={handleSelectProject}
        onNewProject={handleNewProject}
        onDeleteProject={handleDeleteProject}
        onSelectPreset={handleSelectPreset}
        onOpenLibrary={handleOpenLibrary}
        onOpenBlueprintStarter={() => handleOpenBlueprintStarter('package')}
        isLibraryOpen={showLibraryView && !showAdminView}
        libraryCount={Math.max(backendPackages.length, projects.length)}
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
                {showAdminView
                  ? 'Quản trị Superadmin'
                  : showLibraryView
                  ? 'Thư viện gói đã đóng gói'
                  : activeProject
                  ? activeProject.sourceMeta.title
                  : 'Dự án clone mới'}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Authenticated Gmail user summary */}
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-mono text-[11px]">{currentUser.email}</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span
                className={
                  isSuperAdmin
                    ? 'font-semibold text-blue-600 dark:text-blue-400'
                    : canDownload
                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }
              >
                {isSuperAdmin
                  ? 'Superadmin'
                  : canDownload
                  ? 'Được cấp phép tải'
                  : 'Chưa cấp phép tải'}
              </span>
            </div>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setShowAdminView((v) => !v)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showAdminView
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>
                  Superadmin{unreadAlertsCount > 0 ? ` (${unreadAlertsCount})` : ''}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              title="Đăng xuất Gmail"
              aria-label="Đăng xuất Gmail"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <LogOut className="h-4 w-4" />
            </button>

            {activeProject && !showAdminView && !showLibraryView && (
              <button
                type="button"
                onClick={handleExportZip}
                disabled={isExporting}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-medium text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                  canDownload
                    ? 'bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {canDownload ? (
                  <Download className="h-3.5 w-3.5" />
                ) : (
                  <Lock className="h-3.5 w-3.5" />
                )}
                <span>
                  {isExporting
                    ? 'Đang tải...'
                    : canDownload
                    ? 'Tải gói cài đặt (.zip)'
                    : 'Xin quyền tải (.zip)'}
                </span>
              </button>
            )}
          </div>
        </header>

        {/* Target Input Bar */}
        {!showAdminView && !showLibraryView && (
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
        )}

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
                    <p className="font-semibold">Thông báo hệ thống</p>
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

          {statusBanner && (
            <div className="mx-auto mt-4 max-w-6xl px-4 sm:px-6">
              <div className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <p className="leading-relaxed">{statusBanner}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setStatusBanner(null)}
                  aria-label="Đóng thông báo"
                  className="rounded p-1 text-emerald-600 hover:bg-emerald-100 dark:text-emerald-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {showAdminView && isSuperAdmin ? (
            <div className="mx-auto max-w-6xl p-4 sm:p-6">
              <SuperadminPanel
                grants={allGrants}
                requests={allRequests}
                notifications={adminNotifications}
                backendPackages={backendPackages}
                onDownloadBackendPackageById={handleDownloadBackendPackageById}
              />
            </div>
          ) : showLibraryView ? (
            <div className="mx-auto max-w-6xl p-4 sm:p-6">
              <PackageLibraryView
                backendPackages={backendPackages}
                localProjects={projects}
                canDownload={canDownload}
                userEmail={currentUser.email}
                myAccessRequest={myAccessRequest}
                onDownloadPackageById={handleDownloadBackendPackageById}
                onOpenLocalProject={handleSelectProject}
                onStartNewClone={handleNewProject}
                onUpdatePackage={handleUpdateLibraryPackage}
                onDeletePackage={handleDeleteLibraryPackage}
                onSubmitAccessRequest={(reason) =>
                  submitDownloadAccessRequest(currentUser, reason)
                }
              />
            </div>
          ) : isCloning ? (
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
                    extractionEvidence={activeProject.extractedData?.extractionEvidence}
                  />
                )}

                {activeTab === 'package' && (
                  <IntegrationPackagePane
                    project={activeProject}
                    moduleSlug={moduleSlug}
                    onModuleSlugChange={setModuleSlug}
                    isolationStrategy={isolationStrategy}
                    onIsolationStrategyChange={setIsolationStrategy}
                    packageLayout={packageLayout}
                    onPackageLayoutChange={setPackageLayout}
                    isExporting={isExporting}
                    onExportPackageZip={handleExportZip}
                    canDownload={canDownload}
                    userEmail={currentUser.email}
                    myAccessRequest={myAccessRequest}
                    onSubmitAccessRequest={(reason) =>
                      submitDownloadAccessRequest(currentUser, reason)
                    }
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
                  ). Sau khi hoàn tất, gói cài đặt chuẩn AI Studio sẽ được lưu trên backend và gửi báo cáo về email Superadmin ({SUPERADMIN_EMAIL}).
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

              <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div className="max-w-2xl">
                    <div className="flex items-center gap-2.5 text-slate-900 dark:text-slate-100">
                      <Layers className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                      <h2 className="font-display text-base font-semibold">
                        03. Tạo gói khung Web AI Studio + Cloudflare Full-Stack
                      </h2>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Xuất sẵn bộ khung dự án web chuẩn{' '}
                      <span className="font-mono">AI_STUDIO_BLUEPRINT.md</span> kèm{' '}
                      <span className="font-mono">README.md</span>,{' '}
                      <span className="font-mono">CLOUDFLARE_DEPLOY.md</span>,{' '}
                      <span className="font-mono">wrangler.toml</span> (D1 · R2 · KV · Cron 03:00 VN), Express Dev Parity cổng 3000, Gmail Auth RS256 và GitHub Actions CI/CD để tải về dạng <span className="font-mono">.zip</span> nạp thẳng vào AI Studio.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenBlueprintStarter('code')}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <Code2 className="h-4 w-4" />
                      <span>Mở xem cấu trúc &amp; Mã nguồn</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadBlueprintStarter()}
                      disabled={isExporting}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Download className="h-4 w-4" />
                      <span>
                        {isExporting ? 'Đang đóng gói...' : 'Tải ngay gói (.zip)'}
                      </span>
                    </button>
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
