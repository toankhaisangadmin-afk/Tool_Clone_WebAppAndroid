import React, { useEffect, useState } from 'react';
import {
  Monitor,
  Tablet,
  Smartphone,
  RotateCcw,
  Maximize2,
  Minimize2,
  Send,
  Loader2,
} from 'lucide-react';

interface PreviewPaneProps {
  title: string;
  detectedKind: 'web' | 'android';
  previewHtml: string;
  isRefining: boolean;
  onRefine: (instruction: string) => Promise<void>;
}

type ViewportSize = 'desktop' | 'tablet' | 'mobile';

export const PreviewPane: React.FC<PreviewPaneProps> = ({
  title,
  detectedKind,
  previewHtml,
  isRefining,
  onRefine,
}) => {
  const [viewport, setViewport] = useState<ViewportSize>(
    detectedKind === 'android' ? 'mobile' : 'desktop'
  );
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [refineInput, setRefineInput] = useState('');

  useEffect(() => {
    setViewport(detectedKind === 'android' ? 'mobile' : 'desktop');
  }, [detectedKind, title]);

  const handleRefineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = refineInput.trim();
    if (!trimmed || isRefining) return;
    await onRefine(trimmed);
    setRefineInput('');
  };

  const frameContent = (
    <div
      className={`flex flex-col bg-slate-100 dark:bg-slate-900 ${
        isFullscreen
          ? 'fixed inset-0 z-50 h-screen w-screen'
          : 'h-[620px] rounded-xl border border-slate-200 dark:border-slate-800'
      }`}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5 rounded-t-xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-medium text-slate-900 dark:text-slate-100">
            {detectedKind === 'android'
              ? 'Mô phỏng ứng dụng Android'
              : 'Xem trước trang web'}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
            |
          </span>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {viewport === 'desktop'
              ? '100% Desktop'
              : viewport === 'tablet'
              ? '768 × 1024'
              : '390 × 844'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Kích thước khung xem trước"
            className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900"
          >
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              title="Chế độ máy tính"
              aria-label="Chế độ máy tính"
              className={`rounded-md p-1.5 transition-colors ${
                viewport === 'desktop'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('tablet')}
              title="Chế độ máy tính bảng"
              aria-label="Chế độ máy tính bảng"
              className={`rounded-md p-1.5 transition-colors ${
                viewport === 'tablet'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Tablet className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              title="Chế độ điện thoại"
              aria-label="Chế độ điện thoại"
              className={`rounded-md p-1.5 transition-colors ${
                viewport === 'mobile'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            title="Tải lại khung xem trước"
            aria-label="Tải lại khung xem trước"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            title={isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
            aria-label={isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Viewport Stage */}
      <div className="flex flex-1 items-center justify-center overflow-auto p-4">
        {viewport === 'mobile' ? (
          <div className="flex h-full max-h-[680px] w-[390px] max-w-full flex-col overflow-hidden rounded-[32px] border-[6px] border-slate-900 bg-white shadow-lg dark:border-slate-700">
            <div className="flex h-6 shrink-0 items-center justify-center bg-slate-900 dark:bg-slate-800">
              <div className="h-1.5 w-16 rounded-full bg-slate-700 dark:bg-slate-600" />
            </div>
            <iframe
              key={`mobile-${reloadNonce}`}
              title={`Xem trước ${title}`}
              sandbox="allow-scripts"
              srcDoc={previewHtml}
              className="h-full w-full flex-1 border-0 bg-white"
            />
          </div>
        ) : (
          <div
            className={`h-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm transition-all dark:border-slate-700 ${
              viewport === 'tablet' ? 'w-[768px] max-w-full' : 'w-full'
            }`}
          >
            <iframe
              key={`desktop-${reloadNonce}`}
              title={`Xem trước ${title}`}
              sandbox="allow-scripts"
              srcDoc={previewHtml}
              className="h-full w-full border-0 bg-white"
            />
          </div>
        )}
      </div>

      {/* Iterative Refinement Bar */}
      <form
        onSubmit={handleRefineSubmit}
        className="flex items-center gap-2.5 border-t border-slate-200 bg-white px-4 py-2.5 rounded-b-xl dark:border-slate-800 dark:bg-slate-950"
      >
        <input
          type="text"
          value={refineInput}
          onChange={(e) => setRefineInput(e.target.value)}
          disabled={isRefining}
          placeholder="Nhập yêu cầu chỉnh sửa bản clone này (ví dụ: 'Chuyển sang giao diện tối', 'Thêm bộ lọc sản phẩm', 'Việt hóa menu')..."
          aria-label="Yêu cầu chỉnh sửa bản clone"
          className="h-9 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={isRefining || !refineInput.trim()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 dark:bg-blue-600 dark:hover:bg-blue-500"
        >
          {isRefining ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Đang cập nhật...</span>
            </>
          ) : (
            <>
              <Send className="h-3.5 w-3.5" />
              <span>Cập nhật clone</span>
            </>
          )}
        </button>
      </form>
    </div>
  );

  return frameContent;
};
