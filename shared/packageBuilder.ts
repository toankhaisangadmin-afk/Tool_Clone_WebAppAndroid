import JSZip from 'jszip';
import type { CloneProject, IsolationStrategy, PackageLayout } from '../src/types/clone.ts';
import {
  buildCloudflareBlueprintSupportFiles,
  buildCloudflareDeployMd,
  buildReadmeMd,
  CLOUDFLARE_AI_BLUEPRINT_DOC,
  type BlueprintScaffoldOptions,
} from './cloudflareBlueprintBuilder.ts';

export interface PackageBuildOptions {
  moduleSlug: string;
  isolationStrategy: IsolationStrategy;
  packageLayout?: PackageLayout;
}

export interface VirtualPackageFile {
  path: string;
  description: string;
  content: string;
}

export function sanitizeModuleSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || 'cloned-module';
}

function toSafeIdentifier(slug: string): string {
  return slug.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'cloned_module';
}

function toPascalCase(slug: string): string {
  const parts = slug.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  const joined = parts
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join('');
  return joined ? `${joined}Module` : 'ClonedModule';
}

export function buildIntegrationPrompt(
  project: CloneProject,
  options: PackageBuildOptions
): string {
  const slug = sanitizeModuleSlug(options.moduleSlug);
  const componentName = toPascalCase(slug);
  const defaultMode = options.isolationStrategy === 'scoped-native' ? 'native' : 'embed';

  const hasRecoveredSources = Boolean(
    project.extractedData?.extractionEvidence?.recoveredSources?.length
  );

  return `Tôi muốn tích hợp module "${project.sourceMeta.title}" (đã được clone từ ${project.sourceMeta.sourceUrl}) vào ứng dụng AI Studio hiện tại của tôi mà KHÔNG làm xung đột CSS, router, state hay ghi đè file src/App.tsx / package.json gốc.

Tôi đã giải nén thư mục \`src/modules/${slug}/\` từ gói cài đặt vào dự án. Hãy thực hiện đúng các bước sau:
1. Giữ nguyên toàn bộ file gốc của dự án hiện tại, CHỈ import \`${componentName}\` từ \`./modules/${slug}\`.
2. Gắn \`<${componentName} mode="${defaultMode}" />\` vào một tab, trang con, hoặc route mới trong giao diện hiện có.
3. Không sửa global CSS (index.css) vì module đã tự cô lập bằng \`[data-repokit-scope="${slug}"]\`, tiền tố lưu trữ \`repokit_${toSafeIdentifier(slug)}_\`, và chế độ iframe cách ly \`EmbedFrame\`.
4. Nếu cần dữ liệu thô để tái sử dụng cho phần khác của app, đọc từ \`src/modules/${slug}/data/extracted-data.json\`.
5. Để xem bằng chứng kỹ thuật REA (route, API endpoints, vendor fingerprints, module graph, storage keys), tham khảo \`src/modules/${slug}/data/rea-evidence.json\`${hasRecoveredSources ? ' và thư mục `recovered-sources/`' : ''}.`;
}

function buildBlueprintOpts(project: CloneProject, slug: string): BlueprintScaffoldOptions {
  const colors = project.blueprint?.designTokens?.colors || [];
  return {
    slug,
    title: project.sourceMeta?.title || slug,
    subtitle:
      project.sourceMeta?.subtitle ||
      project.extractedData?.rawDescription ||
      `Ứng dụng ${project.sourceMeta?.title || slug} chuẩn AI Studio + Cloudflare Full-Stack.`,
    superadminEmail: 'toankhaisangadmin@gmail.com',
    primaryColor: colors[0]?.hex || '#2563EB',
    catalogItems: (project.extractedData?.structuredItems || []).slice(0, 8).map((item) => ({
      title: item.title,
      description: item.description,
      meta: item.meta,
    })),
  };
}

export function buildPackageVirtualFiles(
  project: CloneProject,
  options: PackageBuildOptions
): VirtualPackageFile[] {
  const slug = sanitizeModuleSlug(options.moduleSlug);
  const blueprintOpts = buildBlueprintOpts(project, slug);
  const safeId = toSafeIdentifier(slug);
  const componentName = toPascalCase(slug);
  const defaultMode = options.isolationStrategy === 'scoped-native' ? 'native' : 'embed';

  const colors = project.blueprint?.designTokens?.colors || [];
  const primaryHex = colors[0]?.hex || '#2563EB';
  const surfaceHex = colors[1]?.hex || '#F8FAFC';
  const accentHex = colors[2]?.hex || '#0F172A';

  const extractedPayload = {
    sourceMeta: project.sourceMeta,
    designTokens: project.blueprint?.designTokens,
    extractedData: project.extractedData || {
      rawTitle: project.sourceMeta.title,
      rawDescription: project.sourceMeta.subtitle,
      language: 'vi',
      navItems: [],
      headings: [],
      ctas: [],
      sections: [],
      structuredItems: [],
      mediaUrls: [],
      jsonLdSummary: [],
      fonts: [],
      rawTextPreview: '',
    },
  };

  const rawEvidence = project.extractedData?.extractionEvidence;
  const reaEvidencePayload = rawEvidence
    ? {
        sourceUrl: project.sourceMeta.sourceUrl,
        detectedKind: project.sourceMeta.detectedKind,
        analysisMode: rawEvidence.analysisMode || 'rea-static-bundle',
        frameworkHints: rawEvidence.frameworkHints || [],
        vendorFingerprints: rawEvidence.vendorFingerprints || [],
        discoveredRoutes: rawEvidence.discoveredRoutes || [],
        discoveredEndpoints: rawEvidence.discoveredEndpoints || [],
        moduleEdges: rawEvidence.moduleEdges || [],
        storageKeys: rawEvidence.storageKeys || [],
        webMcpDeclarations: rawEvidence.webMcpDeclarations || [],
        sourceMapFilesFound: rawEvidence.sourceMapFilesFound || 0,
        sourceMapDetails: rawEvidence.sourceMapDetails || [],
        recoveredSourcePaths: rawEvidence.recoveredSourcePaths || [],
        recoveredFilesCount: rawEvidence.recoveredSources?.length || 0,
        cssVariables: rawEvidence.cssVariables || {},
        limitations: rawEvidence.limitations || [],
      }
    : null;

  const manifest = {
    schemaVersion: '1.1',
    packageId: project.id,
    moduleSlug: slug,
    componentName,
    isolationStrategy: options.isolationStrategy,
    defaultRenderMode: defaultMode,
    cssScopeSelector: `[data-repokit-scope="${slug}"]`,
    storagePrefix: `repokit_${safeId}_`,
    entryFile: `src/modules/${slug}/index.tsx`,
    embedFrameFile: `src/modules/${slug}/EmbedFrame.tsx`,
    dataFile: `src/modules/${slug}/data/extracted-data.json`,
    reaEvidenceFile: `src/modules/${slug}/data/rea-evidence.json`,
    sourceKind: project.sourceMeta.detectedKind,
    sourceUrl: project.sourceMeta.sourceUrl,
    originalOutputStack: project.outputStack,
    peerDependencies: ['react', 'lucide-react'],
  };

  const moduleCss = `/* Conflict-Free Scoped Styles for ${slug} */
[data-repokit-scope="${slug}"] {
  --rk-${slug}-primary: ${/^#[0-9a-fA-F]{3,8}$/.test(primaryHex) ? primaryHex : '#2563EB'};
  --rk-${slug}-surface: ${/^#[0-9a-fA-F]{3,8}$/.test(surfaceHex) ? surfaceHex : '#F8FAFC'};
  --rk-${slug}-accent: ${/^#[0-9a-fA-F]{3,8}$/.test(accentHex) ? accentHex : '#0F172A'};
  isolation: isolate;
  contain: layout style;
}

[data-repokit-scope="${slug}"] * {
  box-sizing: border-box;
}
`;

  const storageTs = `// Namespaced storage helper preventing key collisions with host AI Studio app
const STORAGE_PREFIX = 'repokit_${safeId}_';

export function getModuleStorageItem<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function setModuleStorageItem<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or restricted iframe errors
  }
}

export function clearModuleStorage(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore
  }
}
`;

  const standaloneHtmlTs = `// Auto-generated standalone preview bundle for zero-conflict EmbedFrame rendering
export const STANDALONE_HTML = ${JSON.stringify(project.previewHtml)};
`;

  const embedFrameTsx = `import React from 'react';
import { STANDALONE_HTML } from './standaloneHtml';

export interface EmbedFrameProps {
  title?: string;
  height?: number | string;
  className?: string;
}

export const EmbedFrame: React.FC<EmbedFrameProps> = ({
  title = ${JSON.stringify(project.sourceMeta.title)},
  height = 640,
  className = '',
}) => {
  return (
    <div
      data-repokit-scope="${slug}"
      className={\`w-full overflow-hidden rounded-xl border border-slate-200 bg-white \${className}\`}
    >
      <iframe
        title={title}
        srcDoc={STANDALONE_HTML}
        sandbox="allow-scripts"
        style={{ width: '100%', height: typeof height === 'number' ? \`\${height}px\` : height, border: 0 }}
      />
    </div>
  );
};
`;

  const nativeViewTsx = `import React, { useState } from 'react';
import extractedPayload from './data/extracted-data.json';
import { getModuleStorageItem, setModuleStorageItem } from './storage';
import './module.css';

export interface NativeModuleViewProps {
  className?: string;
}

export const NativeModuleView: React.FC<NativeModuleViewProps> = ({ className = '' }) => {
  const { sourceMeta, extractedData } = extractedPayload;
  const [activeTab, setActiveTab] = useState<string>(() =>
    getModuleStorageItem('active_tab', 'items')
  );
  const [search, setSearch] = useState('');

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    setModuleStorageItem('active_tab', tab);
  };

  const items = (extractedData?.structuredItems || []).filter(
    (item) =>
      !search.trim() ||
      item.title.toLowerCase().includes(search.toLowerCase()) ||
      item.description.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <section
      data-repokit-scope="${slug}"
      className={\`rounded-xl border border-slate-200 bg-white p-6 text-slate-900 \${className}\`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{sourceMeta.title}</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {sourceMeta.developerOrDomain} · {sourceMeta.categoryOrType}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => handleTabChange('items')}
            className={\`rounded-md px-3 py-1.5 text-xs font-medium \${
              activeTab === 'items' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }\`}
          >
            Dữ liệu chính ({items.length})
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('sections')}
            className={\`rounded-md px-3 py-1.5 text-xs font-medium \${
              activeTab === 'sections' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }\`}
          >
            Cấu trúc trang ({extractedData?.sections?.length || 0})
          </button>
        </div>
      </div>

      <div className="mt-4">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Lọc dữ liệu đã trích xuất..."
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
        />
      </div>

      {activeTab === 'items' ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {items.map((item, idx) => (
            <div key={idx} className="rounded-lg border border-slate-200 p-4">
              <div className="text-sm font-semibold text-slate-900">{item.title}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.description}</p>
              {item.meta && (
                <div className="mt-2 text-[11px] font-medium text-slate-500">{item.meta}</div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-4 space-y-2.5">
          {(extractedData?.sections || []).map((sec, idx) => (
            <div key={idx} className="rounded-lg border border-slate-200 p-3.5">
              <div className="text-xs font-semibold text-slate-900">{sec.heading}</div>
              <p className="mt-1 text-xs text-slate-600">{sec.summary}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
`;

  const indexTsx = `import React from 'react';
import extractedPayload from './data/extracted-data.json';
import { EmbedFrame } from './EmbedFrame';
import { NativeModuleView } from './NativeModuleView';

export interface ${componentName}Props {
  mode?: 'embed' | 'native';
  height?: number | string;
  className?: string;
}

export const MODULE_MANIFEST = ${JSON.stringify(manifest, null, 2)};
export const EXTRACTED_DATA = extractedPayload;

export const ${componentName}: React.FC<${componentName}Props> = ({
  mode = '${defaultMode}',
  height = 640,
  className = '',
}) => {
  if (mode === 'native') {
    return <NativeModuleView className={className} />;
  }
  return <EmbedFrame height={height} className={className} />;
};

export default ${componentName};
`;

  const guideMd = `# Hướng dẫn tích hợp & triển khai "${project.sourceMeta.title}"

Gói cài đặt này được đóng gói hoàn chỉnh từ backend Repokit với **2 phương án sử dụng**:

---

## Phương án A — Chuyển thẳng vào AI Studio để Publish hoặc đẩy GitHub → Cloudflare Pages

Thư mục \`standalone-project/\` trong gói \`.zip\` đã được chuẩn hóa đầy đủ cấu hình (\`package.json\`, \`vite.config.ts\`, \`tsconfig.json\`, \`metadata.json\`, \`wrangler.toml\`, \`.node-version\`).

1. **Chạy & Publish trực tiếp trong Google AI Studio**:
   - Tạo dự án trống trong Google AI Studio (React + Vite) và nạp toàn bộ các tệp trong thư mục \`standalone-project/\`.
   - Kiểm tra bản xem trước hoạt động bình thường rồi bấm **Share / Publish** ngay trên AI Studio.
2. **Đẩy lên GitHub → Deploy tự động lên Cloudflare Pages**:
   - Đưa mã nguồn trong \`standalone-project/\` lên repository GitHub của bạn (\`git init && git add . && git commit -m "init" && git push\`).
   - Vào **Cloudflare Dashboard → Workers & Pages → Create → Connect to Git** → chọn repo vừa đẩy.
   - Thiết lập Build:
     - **Framework preset**: \`Vite\`
     - **Build command**: \`npm run build\`
     - **Build output directory**: \`dist\`
     - Node.js \`22\` được nhận tự động qua tệp \`.node-version\`, cấu hình Cloudflare nằm sẵn trong \`wrangler.toml\`.

---

## Phương án B — Tích hợp không xung đột vào dự án AI Studio đang viết sẵn

1. Giải nén và chỉ chép thư mục \`src/modules/${slug}/\` vào \`src/\` của dự án AI Studio đích (không ghi đè \`src/App.tsx\`, \`src/index.css\` hay \`package.json\`).
2. Gắn vào trang hoặc tab bất kỳ:
   \`\`\`tsx
   import { ${componentName} } from './modules/${slug}';

   <${componentName} mode="${defaultMode}" height={680} />
   \`\`\`
3. Cơ chế chống xung đột đã bật sẵn:
   - \`mode="embed"\` chạy cô lập trong \`iframe\` (\`EmbedFrame.tsx\`).
   - \`mode="native"\` khóa CSS trong \`[data-repokit-scope="${slug}"]\` và dùng tiền tố lưu trữ \`repokit_${safeId}_\`.
4. Hoặc mở \`AISTUDIO_PROMPT.txt\` dán thẳng vào khung chat AI Studio đích để AI tự động nối module.

---

## Phương án C — Tận dụng dữ liệu phân tích kỹ thuật REA

- \`src/modules/${slug}/data/rea-evidence.json\`: chứa danh sách **Routes**, **API / RPC / WebSocket endpoints**, **Vendor fingerprints**, **Module import graph**, **Storage keys** và **Source-map provenance**.
${rawEvidence?.recoveredSources?.length ? `- \`recovered-sources/\`: chứa ${rawEvidence.recoveredSources.length} tệp mã nguồn gốc khôi phục từ source-map công khai để đối chiếu logic khi nâng cấp.` : ''}
`;

  const promptTxt = buildIntegrationPrompt(project, options);

  return [
    {
      path: 'aistudio-module.json',
      description: 'Tệp khai báo định danh module và cấu hình chống xung đột',
      content: JSON.stringify(manifest, null, 2),
    },
    {
      path: `src/modules/${slug}/index.tsx`,
      description: `Component chính <${componentName} /> (hỗ trợ mode="embed" và mode="native")`,
      content: indexTsx,
    },
    {
      path: `src/modules/${slug}/EmbedFrame.tsx`,
      description: 'Wrapper cách ly iframe 0% xung đột CSS/JS/Router',
      content: embedFrameTsx,
    },
    {
      path: `src/modules/${slug}/NativeModuleView.tsx`,
      description: 'Component React hiển thị dữ liệu trích xuất với CSS Scope',
      content: nativeViewTsx,
    },
    {
      path: `src/modules/${slug}/module.css`,
      description: `CSS khóa phạm vi [data-repokit-scope="${slug}"]`,
      content: moduleCss,
    },
    {
      path: `src/modules/${slug}/storage.ts`,
      description: `Helper localStorage gắn tiền tố repokit_${safeId}_`,
      content: storageTs,
    },
    {
      path: `src/modules/${slug}/standaloneHtml.ts`,
      description: 'Bundle HTML tự chạy cho EmbedFrame',
      content: standaloneHtmlTs,
    },
    {
      path: `src/modules/${slug}/data/extracted-data.json`,
      description: 'Toàn bộ dữ liệu, nội dung, media URL & design tokens',
      content: JSON.stringify(extractedPayload, null, 2),
    },
    {
      path: `src/modules/${slug}/data/rea-evidence.json`,
      description: 'Bằng chứng kỹ thuật REA (routes, API endpoints, vendor fingerprints, module graph)',
      content: JSON.stringify(reaEvidencePayload, null, 2),
    },
    {
      path: 'README.md',
      description: 'Hướng dẫn cài đặt nhanh trong Google AI Studio, Local Dev & cấu trúc thư mục',
      content:
        project.files.find((f) => f.path === 'README.md')?.content ||
        buildReadmeMd(blueprintOpts),
    },
    {
      path: 'CLOUDFLARE_DEPLOY.md',
      description: 'Lệnh Wrangler từng bước (D1 · R2 · KV · Secrets · GitHub Actions CI/CD)',
      content:
        project.files.find((f) => f.path === 'CLOUDFLARE_DEPLOY.md')?.content ||
        buildCloudflareDeployMd(blueprintOpts),
    },
    {
      path: 'AI_STUDIO_BLUEPRINT.md',
      description: 'Quy chuẩn kiến trúc Cloudflare Full-Stack + Gmail Auth (AI Studio Blueprint)',
      content:
        project.files.find((f) => f.path === 'AI_STUDIO_BLUEPRINT.md')?.content ||
        CLOUDFLARE_AI_BLUEPRINT_DOC,
    },
    {
      path: 'AISTUDIO_INTEGRATION_GUIDE.md',
      description: 'Hướng dẫn đầy đủ AI Studio Publish, GitHub -> Cloudflare & tích hợp module',
      content: guideMd,
    },
    {
      path: 'AISTUDIO_PROMPT.txt',
      description: 'Prompt mẫu để dán vào AI Studio tự động nối module',
      content: promptTxt,
    },
  ];
}

function buildStandaloneBoilerplateFiles(
  project: CloneProject,
  slug: string,
  existingPaths: Set<string>
): Array<{ path: string; content: string }> {
  const extras: Array<{ path: string; content: string }> = [];
  const addIfMissing = (relPath: string, content: string) => {
    if (!existingPaths.has(relPath.toLowerCase())) {
      extras.push({ path: relPath, content });
      existingPaths.add(relPath.toLowerCase());
    }
  };

  const titleSafe = project.sourceMeta.title || slug;
  const descSafe =
    project.sourceMeta.subtitle ||
    project.extractedData?.rawDescription ||
    `Ứng dụng ${titleSafe} được đóng gói từ Repokit.`;
  const blueprintOpts = buildBlueprintOpts(project, slug);

  addIfMissing(
    'metadata.json',
    JSON.stringify(
      {
        name: titleSafe.slice(0, 80),
        description: descSafe.slice(0, 220),
        requestFramePermissions: [],
      },
      null,
      2
    )
  );

  addIfMissing(
    'package.json',
    JSON.stringify(
      {
        name: slug,
        private: true,
        version: '1.0.0',
        type: 'module',
        scripts: {
          dev: 'tsx server.ts',
          build: 'vite build',
          start: 'tsx server.ts',
          preview: 'vite preview',
          lint: 'tsc --noEmit',
        },
        dependencies: {
          dotenv: '^16.4.7',
          express: '^4.21.2',
          firebase: '^11.6.0',
          'lucide-react': '^0.546.0',
          react: '^19.0.1',
          'react-dom': '^19.0.1',
          tsx: '^4.19.2',
        },
        devDependencies: {
          '@tailwindcss/vite': '^4.3.3',
          '@types/express': '^4.17.21',
          '@types/node': '^22.14.0',
          '@types/react': '^19.0.10',
          '@types/react-dom': '^19.0.10',
          '@vitejs/plugin-react': '^4.5.2',
          tailwindcss: '^4.3.3',
          typescript: '^5.8.2',
          vite: '^6.3.5',
        },
      },
      null,
      2
    )
  );

  addIfMissing(
    'tsconfig.json',
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          useDefineForClassFields: true,
          lib: ['ES2022', 'DOM', 'DOM.Iterable'],
          module: 'ESNext',
          skipLibCheck: true,
          moduleResolution: 'bundler',
          allowImportingTsExtensions: true,
          resolveJsonModule: true,
          isolatedModules: true,
          noEmit: true,
          jsx: 'react-jsx',
        },
        include: ['src', 'cloudflare', 'server.ts'],
        exclude: ['dist'],
      },
      null,
      2
    )
  );

  addIfMissing(
    'vite.config.ts',
    `import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
});
`
  );

  addIfMissing('src/vite-env.d.ts', `/// <reference types="vite/client" />\n`);
  addIfMissing('src/index.css', `@import "tailwindcss";\n@custom-variant dark (&:where(.dark, .dark *));\n`);

  // For Android Kotlin projects, provide a runnable web showcase entry so AI Studio Publish & Cloudflare Pages succeed cleanly
  if (project.sourceMeta.detectedKind === 'android') {
    addIfMissing(
      'src/App.tsx',
      `import React from 'react';

const STANDALONE_PREVIEW = ${JSON.stringify(project.previewHtml)};

export default function App() {
  return (
    <main className="min-h-screen w-full bg-slate-950 flex flex-col">
      <iframe
        title=${JSON.stringify(titleSafe)}
        srcDoc={STANDALONE_PREVIEW}
        sandbox="allow-scripts"
        className="w-full flex-1 border-0 min-h-screen"
      />
    </main>
  );
}
`
    );
  }

  addIfMissing(
    'src/main.tsx',
    `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
`
  );

  addIfMissing(
    'index.html',
    `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${titleSafe.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</title>
    <meta name="description" content="${descSafe.replace(/"/g, '&quot;').replace(/</g, '&lt;')}" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`
  );

  // Add full Cloudflare Workers + D1 + R2 + KV + Gmail Auth + GitHub Actions + README/.md blueprint files
  const cfSupportFiles = buildCloudflareBlueprintSupportFiles(blueprintOpts);
  for (const cfFile of cfSupportFiles) {
    addIfMissing(cfFile.path, cfFile.content);
  }

  return extras;
}

function sanitizeZipRelativePath(rawPath: string): string {
  const parts = rawPath
    .replace(/\\/g, '/')
    .replace(/[:\0]/g, '')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== '.' && seg !== '..');
  return parts.join('/');
}

export async function buildPackageZipBytes(
  project: CloneProject,
  options: PackageBuildOptions
): Promise<{ bytes: Uint8Array; filename: string; totalFiles: number }> {
  const zip = new JSZip();
  const slug = sanitizeModuleSlug(options.moduleSlug);
  const layout: PackageLayout =
    options.packageLayout || project.defaultPackageLayout || 'hybrid-module';
  const virtualFiles = buildPackageVirtualFiles(project, options);

  const writtenPaths = new Set<string>();
  const writeZipFile = (relPath: string, content: string, overwrite = true) => {
    const clean = sanitizeZipRelativePath(relPath);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!overwrite && writtenPaths.has(key)) return;
    zip.file(clean, content);
    writtenPaths.add(key);
  };

  if (layout === 'aistudio-root') {
    const existingRootPaths = new Set<string>();
    for (const file of project.files) {
      const cleanPath = sanitizeZipRelativePath(file.path) || 'file.txt';
      existingRootPaths.add(cleanPath.toLowerCase());
      writeZipFile(cleanPath, file.content, true);
    }

    const boilerplateFiles = buildStandaloneBoilerplateFiles(
      project,
      slug,
      existingRootPaths
    );
    for (const bf of boilerplateFiles) {
      writeZipFile(bf.path, bf.content, false);
    }

    for (const vf of virtualFiles) {
      if (
        vf.path === 'README.md' ||
        vf.path === 'CLOUDFLARE_DEPLOY.md' ||
        vf.path === 'AI_STUDIO_BLUEPRINT.md' ||
        vf.path === 'AISTUDIO_INTEGRATION_GUIDE.md' ||
        vf.path === 'AISTUDIO_PROMPT.txt'
      ) {
        writeZipFile(vf.path, vf.content, false);
      }
    }

    writeZipFile('preview-standalone.html', project.previewHtml, false);
  } else {
    for (const vf of virtualFiles) {
      writeZipFile(vf.path, vf.content, true);
    }

    const existingStandalonePaths = new Set<string>();
    for (const file of project.files) {
      const cleanPath = sanitizeZipRelativePath(file.path) || 'file.txt';
      existingStandalonePaths.add(cleanPath.toLowerCase());
      writeZipFile(`standalone-project/${cleanPath}`, file.content, true);
    }

    const boilerplateFiles = buildStandaloneBoilerplateFiles(
      project,
      slug,
      existingStandalonePaths
    );
    for (const bf of boilerplateFiles) {
      writeZipFile(`standalone-project/${bf.path}`, bf.content, false);
    }

    writeZipFile('standalone-project/preview-standalone.html', project.previewHtml, false);
  }

  const recoveredSources = project.extractedData?.extractionEvidence?.recoveredSources || [];
  for (const rf of recoveredSources) {
    const safeRel = sanitizeZipRelativePath(rf.path);
    if (!safeRel) continue;
    writeZipFile(`recovered-sources/${safeRel}`, rf.content, false);
  }

  const bytes = await zip.generateAsync({ type: 'uint8array' });
  return {
    bytes,
    filename: `${slug}-aistudio-package.zip`,
    totalFiles: writtenPaths.size,
  };
}
