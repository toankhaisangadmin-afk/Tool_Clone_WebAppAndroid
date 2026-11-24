import JSZip from 'jszip';
import type { CloneProject, IsolationStrategy } from '../types/clone';

export interface PackageBuildOptions {
  moduleSlug: string;
  isolationStrategy: IsolationStrategy;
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

  return `Tôi muốn tích hợp module "${project.sourceMeta.title}" (đã được clone từ ${project.sourceMeta.sourceUrl}) vào ứng dụng AI Studio hiện tại của tôi mà KHÔNG làm xung đột CSS, router, state hay ghi đè file src/App.tsx / package.json gốc.

Tôi đã giải nén thư mục \`src/modules/${slug}/\` từ gói cài đặt vào dự án. Hãy thực hiện đúng các bước sau:
1. Giữ nguyên toàn bộ file gốc của dự án hiện tại, CHỈ import \`${componentName}\` từ \`./modules/${slug}\`.
2. Gắn \`<${componentName} mode="${defaultMode}" />\` vào một tab, trang con, hoặc route mới trong giao diện hiện có.
3. Không sửa global CSS (index.css) vì module đã tự cô lập bằng \`[data-repokit-scope="${slug}"]\`, tiền tố lưu trữ \`repokit_${toSafeIdentifier(slug)}_\`, và chế độ iframe cách ly \`EmbedFrame\`.
4. Nếu cần dữ liệu thô để tái sử dụng cho phần khác của app, đọc từ \`src/modules/${slug}/data/extracted-data.json\`.`;
}

export function buildPackageVirtualFiles(
  project: CloneProject,
  options: PackageBuildOptions
): VirtualPackageFile[] {
  const slug = sanitizeModuleSlug(options.moduleSlug);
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

  const manifest = {
    schemaVersion: '1.0',
    moduleSlug: slug,
    componentName,
    isolationStrategy: options.isolationStrategy,
    defaultRenderMode: defaultMode,
    cssScopeSelector: `[data-repokit-scope="${slug}"]`,
    storagePrefix: `repokit_${safeId}_`,
    entryFile: `src/modules/${slug}/index.tsx`,
    embedFrameFile: `src/modules/${slug}/EmbedFrame.tsx`,
    dataFile: `src/modules/${slug}/data/extracted-data.json`,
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

/**
 * Zero-conflict isolated frame.
 * Runs inside sandbox="allow-scripts" so CSS, Tailwind classes, global JS,
 * and routing never collide with the host AI Studio application.
 */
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
  /**
   * "embed": Cách ly hoàn toàn trong iframe sandbox (0% xung đột CSS/Router/State)
   * "native": Render trực tiếp bằng React DOM với CSS Scope [data-repokit-scope="${slug}"]
   */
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

  const guideMd = `# Hướng dẫn tích hợp module "${project.sourceMeta.title}" vào Google AI Studio

Gói cài đặt này được đóng gói theo chuẩn **module độc lập chống xung đột** để bạn có thể chèn trực tiếp vào một dự án React + Vite + Tailwind CSS đang viết trong Google AI Studio mà không làm hỏng giao diện hay logic sẵn có.

## 1. Cấu trúc gói tải về
- \`aistudio-module.json\`: Tệp khai báo định danh module, CSS scope và tiền tố lưu trữ.
- \`src/modules/${slug}/index.tsx\`: Component cổng vào chính \`<${componentName} />\`.
- \`src/modules/${slug}/EmbedFrame.tsx\`: Chế độ nhúng cách ly hoàn toàn qua \`iframe\` (\`sandbox="allow-scripts"\`).
- \`src/modules/${slug}/NativeModuleView.tsx\`: Chế độ render React trực tiếp dùng dữ liệu thật từ \`extracted-data.json\`.
- \`src/modules/${slug}/module.css\`: Bộ CSS đã khóa phạm vi trong \`[data-repokit-scope="${slug}"]\`.
- \`src/modules/${slug}/storage.ts\`: Bộ lưu trữ \`localStorage\` dùng tiền tố \`repokit_${safeId}_\`.
- \`src/modules/${slug}/data/extracted-data.json\`: Toàn bộ dữ liệu trích xuất từ nguồn gốc.
- \`standalone-project/\`: Toàn bộ mã nguồn dự án độc lập (Web Vite/HTML hoặc Android Kotlin).
- \`AISTUDIO_PROMPT.txt\`: Câu lệnh mẫu để dán trực tiếp vào khung chat AI Studio.

## 2. Cơ chế chống xung đột (Conflict-Free Guarantees)
1. **Không ghi đè tệp gốc**: Toàn bộ mã tích hợp nằm gọn trong \`src/modules/${slug}/\`, không chạm vào \`src/App.tsx\`, \`src/index.css\` hay \`package.json\`.
2. **Cách ly CSS tuyệt đối**:
   - Ở chế độ \`mode="embed"\` (mặc định an toàn), module chạy bên trong \`iframe\` riêng biệt nên 100% không xung đột Tailwind, font chữ hay reset CSS.
   - Ở chế độ \`mode="native"\`, mọi quy tắc CSS đều bị giới hạn trong \`[data-repokit-scope="${slug}"]\`.
3. **Cách ly State & Storage**: Mọi khóa lưu trình duyệt đều gắn tiền tố \`repokit_${safeId}_\`.

## 3. Ba bước tích hợp nhanh vào dự án AI Studio của bạn
1. Giải nén file \`.zip\` và chép thư mục \`src/modules/${slug}/\` vào thư mục \`src/\` trong dự án AI Studio đích.
2. Trong component hoặc trang bạn muốn hiển thị (ví dụ \`src/App.tsx\` hoặc một route mới), thêm:
   \`\`\`tsx
   import { ${componentName} } from './modules/${slug}';

   // Đặt vào vị trí mong muốn:
   <${componentName} mode="${defaultMode}" height={680} />
   \`\`\`
3. Nếu muốn AI Studio tự động nối router/tab cho bạn, hãy mở tệp \`AISTUDIO_PROMPT.txt\` đi kèm và dán vào khung chat của dự án AI Studio đích.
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
      description: 'Toàn bộ dữ liệu, nội dung, media URL và design tokens trích xuất',
      content: JSON.stringify(extractedPayload, null, 2),
    },
    {
      path: 'AISTUDIO_INTEGRATION_GUIDE.md',
      description: 'Hướng dẫn từng bước tích hợp vào dự án AI Studio hiện có',
      content: guideMd,
    },
    {
      path: 'AISTUDIO_PROMPT.txt',
      description: 'Prompt mẫu để dán vào AI Studio tự động nối module',
      content: promptTxt,
    },
  ];
}

export async function generateIntegrationZipBlob(
  project: CloneProject,
  options: PackageBuildOptions
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const slug = sanitizeModuleSlug(options.moduleSlug);
  const virtualFiles = buildPackageVirtualFiles(project, options);

  for (const vf of virtualFiles) {
    zip.file(vf.path, vf.content);
  }

  for (const file of project.files) {
    const cleanPath = file.path.replace(/^\/+/, '');
    zip.file(`standalone-project/${cleanPath}`, file.content);
  }
  zip.file('standalone-project/preview-standalone.html', project.previewHtml);

  const blob = await zip.generateAsync({ type: 'blob' });
  return {
    blob,
    filename: `${slug}-aistudio-package.zip`,
  };
}
