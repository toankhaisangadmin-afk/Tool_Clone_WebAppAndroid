import React, { useMemo } from 'react';
import { ArrowRight, Globe, Loader2, Smartphone, Link2 } from 'lucide-react';
import type { OutputStack, TargetMode } from '../types/clone';

interface TargetInputBarProps {
  target: string;
  onTargetChange: (value: string) => void;
  mode: TargetMode;
  onModeChange: (mode: TargetMode) => void;
  outputStack: OutputStack;
  onOutputStackChange: (stack: OutputStack) => void;
  customNotes: string;
  onCustomNotesChange: (notes: string) => void;
  isCloning: boolean;
  progressStep: string;
  onSubmit: (e: React.FormEvent) => void;
}

const PACKAGE_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const WEB_TLD_SUFFIXES = ['.com', '.vn', '.io', '.app', '.dev', '.org', '.net', '.ai', '.co', '.me', '.xyz'];

export function inferTargetKind(raw: string, mode: TargetMode): 'web' | 'android' {
  if (mode === 'web') return 'web';
  if (mode === 'android') return 'android';
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.includes('play.google.com/store/apps')) return 'android';
  if (
    !trimmed.includes('/') &&
    !trimmed.includes(' ') &&
    PACKAGE_REGEX.test(trimmed) &&
    !WEB_TLD_SUFFIXES.some((t) => trimmed.endsWith(t))
  ) {
    return 'android';
  }
  return 'web';
}

export const TargetInputBar: React.FC<TargetInputBarProps> = ({
  target,
  onTargetChange,
  mode,
  onModeChange,
  outputStack,
  onOutputStackChange,
  customNotes,
  onCustomNotesChange,
  isCloning,
  progressStep,
  onSubmit,
}) => {
  const effectiveKind = useMemo(() => inferTargetKind(target, mode), [target, mode]);

  const stackOptions = useMemo(() => {
    if (effectiveKind === 'android') {
      return [
        { id: 'kotlin-compose' as OutputStack, label: 'Kotlin + Jetpack Compose' },
        { id: 'kotlin-xml' as OutputStack, label: 'Kotlin + XML Views' },
      ];
    }
    return [
      { id: 'react-tailwind' as OutputStack, label: 'React + Tailwind (Vite)' },
      { id: 'html-tailwind' as OutputStack, label: 'HTML5 + Tailwind CSS' },
    ];
  }, [effectiveKind]);

  return (
    <form
      onSubmit={onSubmit}
      className="border-b border-slate-200 bg-white px-4 py-4 sm:px-6 dark:border-slate-800 dark:bg-slate-950"
    >
      <div className="mx-auto max-w-6xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Chế độ nhận diện nguồn"
            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900"
          >
            {(
              [
                { id: 'auto', label: 'Tự động' },
                { id: 'web', label: 'Link Web (URL)' },
                { id: 'android', label: 'App CH Play' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={mode === item.id}
                onClick={() => onModeChange(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mode === item.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              {effectiveKind === 'android' ? (
                <Smartphone className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              ) : (
                <Globe className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              )}
              <span>
                Đích nhận diện:{' '}
                <strong className="font-medium text-slate-800 dark:text-slate-200">
                  {effectiveKind === 'android' ? 'Ứng dụng Android (CH Play)' : 'Dự án Web'}
                </strong>
              </span>
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={target}
              onChange={(e) => onTargetChange(e.target.value)}
              placeholder={
                effectiveKind === 'android'
                  ? 'Dán link CH Play (https://play.google.com/store/apps/details?id=...) hoặc Package ID (com.duolingo)'
                  : 'Nhập đường dẫn website (https://stripe.com) hoặc link CH Play (play.google.com/...)'
              }
              aria-label="Đường dẫn website hoặc ứng dụng CH Play"
              className="h-11 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-4 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:flex-nowrap">
            <select
              value={
                stackOptions.some((o) => o.id === outputStack)
                  ? outputStack
                  : stackOptions[0].id
              }
              onChange={(e) => onOutputStackChange(e.target.value as OutputStack)}
              aria-label="Công nghệ mã nguồn xuất ra"
              className="h-11 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {stackOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={isCloning || !target.trim()}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              {isCloning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Đang clone...</span>
                </>
              ) : (
                <>
                  <span>Phân tích & Clone</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="text"
            value={customNotes}
            onChange={(e) => onCustomNotesChange(e.target.value)}
            placeholder="Yêu cầu bổ sung (tuỳ chọn): ví dụ 'Việt hóa giao diện', 'Ưu tiên giữ bố cục bảng giá và thanh tìm kiếm'..."
            aria-label="Yêu cầu bổ sung khi clone"
            className="w-full border-0 bg-transparent px-0 py-1 text-xs text-slate-600 placeholder:text-slate-400 focus:outline-none dark:text-slate-300 dark:placeholder:text-slate-500"
          />
          {isCloning && progressStep && (
            <span className="shrink-0 text-xs font-medium text-blue-600 dark:text-blue-400">
              {progressStep}
            </span>
          )}
        </div>
      </div>
    </form>
  );
};
