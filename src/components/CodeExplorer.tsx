import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, FileCode2, FolderTree } from 'lucide-react';
import type { CloneFile } from '../types/clone';

interface CodeExplorerProps {
  files: CloneFile[];
  onUpdateFile: (path: string, newContent: string) => void;
}

export const CodeExplorer: React.FC<CodeExplorerProps> = ({
  files,
  onUpdateFile,
}) => {
  const [selectedPath, setSelectedPath] = useState<string>(
    files[0]?.path || ''
  );
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    if (!files.some((f) => f.path === selectedPath)) {
      setSelectedPath(files[0]?.path || '');
    }
  }, [files, selectedPath]);

  const activeFile = useMemo(
    () => files.find((f) => f.path === selectedPath) || files[0],
    [files, selectedPath]
  );

  const lineCount = useMemo(
    () => (activeFile ? activeFile.content.split('\n').length : 0),
    [activeFile]
  );

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedPath(activeFile.path);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  if (!files.length) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
        Chưa có tệp mã nguồn nào trong dự án này.
      </div>
    );
  }

  return (
    <div className="flex h-[620px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white md:flex-row dark:border-slate-800 dark:bg-slate-950">
      {/* File Tree */}
      <div className="w-full shrink-0 border-b border-slate-200 bg-slate-50 md:w-64 md:border-b-0 md:border-r dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <FolderTree className="h-3.5 w-3.5" />
            <span>Cấu trúc thư mục</span>
          </span>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {files.length} tệp
          </span>
        </div>

        <ul className="max-h-44 overflow-y-auto p-2 space-y-0.5 md:max-h-[570px]">
          {files.map((file) => {
            const active = file.path === activeFile?.path;
            return (
              <li key={file.path}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPath(file.path);
                    setIsEditing(false);
                  }}
                  className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition-colors ${
                    active
                      ? 'bg-white font-medium text-blue-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-blue-400 dark:ring-slate-700'
                      : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span className="truncate">{file.path}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Code Viewer / Editor */}
      {activeFile && (
        <div className="flex min-w-0 flex-1 flex-col bg-slate-950 text-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="truncate font-mono text-xs font-medium text-slate-200">
                {activeFile.path}
              </span>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {lineCount} dòng · {activeFile.language}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsEditing((v) => !v)}
                className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                {isEditing ? 'Chế độ đọc' : 'Chỉnh sửa tệp'}
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                {copiedPath === activeFile.path ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Đã sao chép</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Sao chép</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {isEditing ? (
            <textarea
              value={activeFile.content}
              onChange={(e) => onUpdateFile(activeFile.path, e.target.value)}
              spellCheck={false}
              aria-label={`Chỉnh sửa ${activeFile.path}`}
              className="flex-1 resize-none bg-slate-950 p-4 font-mono text-xs leading-6 text-slate-100 focus:outline-none"
            />
          ) : (
            <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-6">
              <table className="w-full border-collapse">
                <tbody>
                  {activeFile.content.split('\n').map((line, idx) => (
                    <tr key={idx} className="hover:bg-slate-900/60">
                      <td className="w-10 select-none pr-4 text-right text-slate-600 tabular-nums align-top">
                        {idx + 1}
                      </td>
                      <td className="whitespace-pre text-slate-200">{line || ' '}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
