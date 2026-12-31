import React, { useMemo, useState } from "react";
import { Copy, Check, Download, FileCode2 } from "lucide-react";
import { generateExtensionFiles } from "../engine/extensionGenerator";
import type { CorrectionRule, EngineSettings, SnippetTemplate } from "../types/ekakey";

interface ExportExtensionViewProps {
  rules: CorrectionRule[];
  settings: EngineSettings;
  snippets: SnippetTemplate[];
}

export const ExportExtensionView: React.FC<ExportExtensionViewProps> = ({
  rules,
  settings,
  snippets,
}) => {
  const files = useMemo(
    () => generateExtensionFiles(rules, settings, snippets),
    [rules, settings, snippets]
  );
  const [selectedName, setSelectedName] = useState<string>("manifest.json");
  const [copiedName, setCopiedName] = useState<string | null>(null);
  const [downloadedCount, setDownloadedCount] = useState<number>(0);

  const activeFile = files.find((f) => f.name === selectedName) ?? files[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedName(activeFile.name);
      window.setTimeout(() => setCopiedName(null), 1500);
    } catch {
      // Clipboard may be restricted in some iframes
    }
  };

  const downloadSingle = (name: string, content: string) => {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
    setDownloadedCount((c) => c + 1);
  };

  const handleDownloadAll = () => {
    files.forEach((file, index) => {
      window.setTimeout(() => {
        downloadSingle(file.name, file.content);
      }, index * 140);
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Manifest V3 Browser Extension
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Generated live from your current{" "}
            <span className="font-mono tabular-nums">{rules.length}</span> rules and{" "}
            <span className="font-mono tabular-nums">{snippets.length}</span> snippet macros. Load unpacked in Chrome, Edge, or Brave with zero build step.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadAll}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-indigo-600 text-white hover:bg-slate-800 dark:hover:bg-indigo-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Download all {files.length} files
        </button>
      </div>

      {/* Quick Load Instructions */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
        {[
          { step: "01", title: "Save files", desc: "Place all 7 exported files inside one folder named ekakey-extension." },
          { step: "02", title: "Open Extensions", desc: "Visit chrome://extensions or edge://extensions in your browser." },
          { step: "03", title: "Enable Dev Mode", desc: "Turn on Developer mode in the top-right corner of the page." },
          { step: "04", title: "Load unpacked", desc: "Pick your folder, then press Ctrl + Alt + D on any site to toggle." },
        ].map((item) => (
          <div
            key={item.step}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
          >
            <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
              {item.step}.
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {item.title}
            </div>
            <p className="mt-1 text-slate-600 dark:text-slate-400 leading-5">
              {item.desc}
            </p>
          </div>
        ))}
      </div>

      {/* File Browser & Code Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 divide-y divide-slate-200/70 dark:divide-slate-800/70">
          {files.map((file) => {
            const active = file.name === activeFile.name;
            return (
              <button
                key={file.name}
                type="button"
                onClick={() => setSelectedName(file.name)}
                className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                  active
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50"
                    : "text-slate-600 dark:text-slate-400 hover:bg-white/60 dark:hover:bg-slate-900/50"
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-mono font-medium">
                  <FileCode2 className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">{file.name}</span>
                </div>
                <div className="mt-0.5 pl-5.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {file.role}
                </div>
              </button>
            );
          })}
        </div>

        <div className="min-w-0 flex flex-col">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-700 dark:text-slate-300 truncate">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activeFile.name}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-500 dark:text-slate-400 font-sans">
                {activeFile.role}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedName === activeFile.name ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => downloadSingle(activeFile.name, activeFile.content)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
          </div>
          <pre className="p-4 text-xs leading-5 font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-[480px] overflow-y-auto bg-slate-50/40 dark:bg-slate-950/30">
            <code>{activeFile.content}</code>
          </pre>
        </div>
      </div>

      {downloadedCount > 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Initiated {downloadedCount} file download{downloadedCount === 1 ? "" : "s"}. For rich editors (Gmail, Notion, Google Docs), extend <code className="font-mono">content.js</code> with <code className="font-mono">contenteditable</code> Range selection alongside <code className="font-mono">setRangeText</code>.
        </p>
      )}
    </div>
  );
};
