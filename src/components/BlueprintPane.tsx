import React, { useState } from 'react';
import { Check, Copy, GitFork, Terminal } from 'lucide-react';
import type { CloneBlueprint, ExtractionEvidenceMeta } from '../types/clone';

interface BlueprintPaneProps {
  blueprint: CloneBlueprint;
  detectedKind: 'web' | 'android';
  extractionEvidence?: ExtractionEvidenceMeta;
}

export const BlueprintPane: React.FC<BlueprintPaneProps> = ({
  blueprint,
  detectedKind,
  extractionEvidence,
}) => {
  const [copiedHex, setCopiedHex] = useState<string | null>(null);

  const copyText = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedHex(val);
      setTimeout(() => setCopiedHex(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const discoveredRoutes = extractionEvidence?.discoveredRoutes || [];
  const discoveredEndpoints = extractionEvidence?.discoveredEndpoints || [];
  const vendorFingerprints = extractionEvidence?.vendorFingerprints || [];
  const hasReaHighlights =
    discoveredRoutes.length > 0 ||
    discoveredEndpoints.length > 0 ||
    vendorFingerprints.length > 0;

  return (
    <div className="space-y-6">
      {/* Architecture Summary */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Tổng quan kiến trúc hệ thống
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {blueprint.architectureSummary}
        </p>

        <div className="mt-5 grid gap-6 border-t border-slate-100 pt-5 md:grid-cols-2 dark:border-slate-800/80">
          <div>
            <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Hệ thống màu sắc (Design Tokens)
            </h4>
            <div className="mt-3 space-y-2.5">
              {blueprint.designTokens.colors.map((c, idx) => (
                <div
                  key={`${c.hex}-${idx}`}
                  className="flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="h-5 w-5 shrink-0 rounded border border-slate-300/80 dark:border-slate-700"
                      style={{
                        backgroundColor: /^#[0-9a-fA-F]{3,8}$/.test(c.hex)
                          ? c.hex
                          : '#64748b',
                      }}
                    />
                    <div className="min-w-0">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {c.name}
                      </span>
                      <span className="ml-2 text-slate-500 dark:text-slate-400">
                        — {c.usage}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(c.hex)}
                    className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-slate-600 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
                  >
                    <span>{c.hex}</span>
                    {copiedHex === c.hex ? (
                      <Check className="h-3 w-3 text-emerald-600" />
                    ) : (
                      <Copy className="h-3 w-3 opacity-60" />
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Font chữ & Bố cục chính
              </h4>
              <p className="mt-2 text-xs text-slate-700 dark:text-slate-300">
                <strong className="font-medium">Typography:</strong>{' '}
                {blueprint.designTokens.fonts.join(', ') || 'System Sans'}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                <strong className="font-medium text-slate-700 dark:text-slate-300">
                  Cấu trúc Layout:
                </strong>{' '}
                {blueprint.designTokens.layoutPattern}
              </p>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Tính năng đã tái tạo
              </h4>
              <ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                {blueprint.featuresImplemented.map((feat, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1 w-1 shrink-0 bg-blue-600 dark:bg-blue-400" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Modules / Screens Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            {detectedKind === 'android'
              ? 'Cấu trúc màn hình & Thành phần Android'
              : 'Cấu trúc Component & Mô-đun Web'}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              <tr>
                <th className="px-6 py-3 font-medium">Tên mô-đun</th>
                <th className="px-6 py-3 font-medium">Vai trò</th>
                <th className="px-6 py-3 font-medium">Chi tiết triển khai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {blueprint.modules.map((mod, idx) => (
                <tr
                  key={`${mod.name}-${idx}`}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40"
                >
                  <td className="px-6 py-3 font-mono font-medium text-slate-900 whitespace-nowrap dark:text-slate-100">
                    {mod.name}
                  </td>
                  <td className="px-6 py-3 text-slate-700 whitespace-nowrap dark:text-slate-300">
                    {mod.role}
                  </td>
                  <td className="px-6 py-3 text-slate-600 dark:text-slate-400">
                    {mod.details}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* REA Static Route, API & Runtime Summary */}
      {hasReaHighlights && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <GitFork className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Route, API &amp; Runtime phát hiện tĩnh (REA)
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {vendorFingerprints.length} runtime · {discoveredRoutes.length} route ·{' '}
              {discoveredEndpoints.length} endpoint
            </span>
          </div>

          <div className="mt-4 grid gap-6 md:grid-cols-2">
            <div>
              <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Client Routes phát hiện
              </h4>
              {discoveredRoutes.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  Không có route phụ được khai báo tĩnh.
                </p>
              ) : (
                <ul className="mt-2 max-h-44 divide-y divide-slate-100 overflow-y-auto font-mono text-xs dark:divide-slate-800">
                  {discoveredRoutes.slice(0, 14).map((routePath, idx) => (
                    <li
                      key={`${routePath}-${idx}`}
                      className="truncate py-1.5 text-slate-800 dark:text-slate-200"
                    >
                      {routePath}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                API / RPC / WebSocket Endpoints
              </h4>
              {discoveredEndpoints.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  Chưa ghi nhận endpoint mạng trong mã bundle đã đọc.
                </p>
              ) : (
                <ul className="mt-2 max-h-44 divide-y divide-slate-100 overflow-y-auto font-mono text-[11px] dark:divide-slate-800">
                  {discoveredEndpoints.slice(0, 12).map((ep, idx) => (
                    <li
                      key={`${ep.value}-${idx}`}
                      className="flex items-center justify-between gap-3 py-1.5"
                    >
                      <span className="truncate text-slate-800 dark:text-slate-200">
                        {ep.method ? `${ep.method} ` : ''}
                        {ep.value}
                      </span>
                      <span className="shrink-0 text-slate-500 dark:text-slate-400">
                        {ep.mechanism}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {vendorFingerprints.length > 0 && (
            <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
              Runtime nhận diện:{' '}
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {vendorFingerprints.map((v) => v.name).join(' · ')}
              </span>
            </div>
          )}
        </section>
      )}

      {/* Local Setup Steps */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Hướng dẫn chạy dự án sau khi tải (.zip)
          </h3>
        </div>
        <ol className="mt-4 space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
          {blueprint.setupSteps.map((step, idx) => (
            <li key={idx} className="flex items-start gap-3">
              <span className="font-mono font-semibold text-slate-400 tabular-nums">
                {String(idx + 1).padStart(2, '0')}.
              </span>
              <span className="leading-relaxed">{step}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
};
