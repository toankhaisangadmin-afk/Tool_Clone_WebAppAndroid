import React, { useState } from 'react';
import { ExternalLink, Globe, Smartphone } from 'lucide-react';
import type { CloneSourceMeta } from '../types/clone';

interface SourceMetaStripProps {
  meta: CloneSourceMeta;
  outputStackLabel: string;
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  return url.startsWith('https://') || url.startsWith('http://');
}

export const SourceMetaStrip: React.FC<SourceMetaStripProps> = ({
  meta,
  outputStackLabel,
}) => {
  const [imgError, setImgError] = useState(false);
  const showIcon = Boolean(meta.iconUrl && isSafeHttpUrl(meta.iconUrl) && !imgError);
  const isAndroid = meta.detectedKind === 'android';

  return (
    <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-3 sm:px-6 dark:border-slate-800 dark:bg-slate-900/50">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            {showIcon ? (
              <img
                src={meta.iconUrl}
                alt={`Biểu tượng của ${meta.title}`}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="h-full w-full object-cover"
              />
            ) : isAndroid ? (
              <Smartphone className="h-5 w-5 text-slate-500 dark:text-slate-400" />
            ) : (
              <Globe className="h-5 w-5 text-slate-500 dark:text-slate-400" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {meta.title}
              </h2>
              {isSafeHttpUrl(meta.sourceUrl) && (
                <a
                  href={meta.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Mở liên kết nguồn gốc"
                  className="shrink-0 text-slate-400 transition-colors hover:text-blue-600 dark:hover:text-blue-400"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span>{isAndroid ? 'CH Play (Android)' : 'Website'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px]">
                {meta.packageId || meta.developerOrDomain}
              </span>
              <span aria-hidden="true">·</span>
              <span>{meta.categoryOrType}</span>
              {meta.rating && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{meta.rating} sao</span>
                </>
              )}
              {meta.downloads && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{meta.downloads}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{outputStackLabel}</span>
            </div>
          </div>
        </div>

        {meta.extractedColors.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Bảng màu trích xuất:
            </span>
            <div className="flex items-center gap-1.5">
              {meta.extractedColors.slice(0, 6).map((hex, i) => (
                <div
                  key={`${hex}-${i}`}
                  title={hex}
                  className="h-5 w-5 rounded border border-slate-300/80 dark:border-slate-600"
                  style={{ backgroundColor: /^#[0-9a-fA-F]{3,8}$/.test(hex) ? hex : '#64748b' }}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
