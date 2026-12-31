import React, { useMemo, useRef, useState } from "react";
import {
  Search,
  Plus,
  Trash2,
  Download,
  Upload,
  RotateCcw,
  X,
} from "lucide-react";
import type { AutoTrie } from "../engine/autoTrie";
import type { CorrectionRule, CorrectionSource } from "../types/ekakey";

interface DictionaryViewProps {
  trie: AutoTrie;
  rules: CorrectionRule[];
  ignorePatterns: string[];
  onAddRule: (typo: string, replacement: string, source: CorrectionSource) => void;
  onDeleteRule: (typo: string) => void;
  onImportRules: (incoming: CorrectionRule[]) => void;
  onResetRules: () => void;
  onAddIgnore: (word: string) => void;
  onRemoveIgnore: (word: string) => void;
}

export const DictionaryView: React.FC<DictionaryViewProps> = ({
  trie,
  rules,
  ignorePatterns,
  onAddRule,
  onDeleteRule,
  onImportRules,
  onResetRules,
  onAddIgnore,
  onRemoveIgnore,
}) => {
  const [filter, setFilter] = useState<"all" | CorrectionSource>("all");
  const [search, setSearch] = useState("");
  const [newTypo, setNewTypo] = useState("");
  const [newReplacement, setNewReplacement] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [newIgnore, setNewIgnore] = useState("");
  const [probeWord, setProbeWord] = useState("recieve");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rules
      .filter((r) => (filter === "all" ? true : r.source === filter))
      .filter((r) =>
        q
          ? r.typo.toLowerCase().includes(q) || r.replacement.toLowerCase().includes(q)
          : true
      )
      .sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
  }, [rules, filter, search]);

  const rulesMap = useMemo(() => {
    const map = new Map<string, CorrectionRule>();
    for (const r of rules) map.set(r.typo.toLowerCase(), r);
    return map;
  }, [rules]);

  const ignoreSet = useMemo(() => {
    return new Set(ignorePatterns.map((p) => p.toLowerCase()));
  }, [ignorePatterns]);

  const probeResults = useMemo(() => {
    if (!probeWord.trim()) return [];
    return trie.getHudCandidates(probeWord.trim(), rulesMap, ignoreSet, 5);
  }, [probeWord, trie, rulesMap, ignoreSet]);

  const counts = useMemo(() => {
    return {
      all: rules.length,
      learned: rules.filter((r) => r.source === "learned").length,
      manual: rules.filter((r) => r.source === "manual").length,
      core: rules.filter((r) => r.source === "core").length,
    };
  }, [rules]);

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const t = newTypo.trim().toLowerCase();
    const rep = newReplacement.trim();
    if (!t || !rep) {
      setFormError("Enter both a trigger typo/shortcut and its replacement.");
      return;
    }
    if (t === rep.toLowerCase()) {
      setFormError("Replacement must differ from the trigger word.");
      return;
    }
    onAddRule(t, rep, "manual");
    setNewTypo("");
    setNewReplacement("");
    setFormError(null);
    setStatusMsg(`Saved rule: ${t} → ${rep}`);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify({ rules, ignorePatterns }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ekakey-dictionary.json";
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(`Exported ${rules.length} rules to ekakey-dictionary.json`);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as { rules?: unknown };
        const arr = Array.isArray(parsed) ? parsed : parsed.rules;
        if (!Array.isArray(arr)) {
          setStatusMsg("Invalid JSON format. Expected an array of rules.");
          return;
        }
        const valid: CorrectionRule[] = [];
        for (const item of arr) {
          if (
            item &&
            typeof item === "object" &&
            typeof (item as CorrectionRule).typo === "string" &&
            typeof (item as CorrectionRule).replacement === "string"
          ) {
            const c = item as Partial<CorrectionRule>;
            valid.push({
              typo: c.typo!.trim().toLowerCase(),
              replacement: c.replacement!.trim(),
              count: typeof c.count === "number" ? c.count : 1,
              source:
                c.source === "learned" || c.source === "manual" || c.source === "core"
                  ? c.source
                  : "manual",
              updatedAt: typeof c.updatedAt === "number" ? c.updatedAt : Date.now(),
            });
          }
        }
        onImportRules(valid);
        setStatusMsg(`Imported ${valid.length} rules.`);
      } catch {
        setStatusMsg("Could not parse JSON file.");
      } finally {
        e.target.value = "";
      }
    };
    reader.readAsText(file);
  };

  const handleIgnoreSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newIgnore.trim();
    if (!cleaned) return;
    onAddIgnore(cleaned);
    setNewIgnore("");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            autoTrie Dictionary &amp; Rules
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Inspect personal learned pairs, add shortcut expansions, exclude technical terms, and test prefix or edit-distance lookup against{" "}
            <span className="font-mono tabular-nums">{trie.size()}</span> indexed words.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => {
              onResetRules();
              setStatusMsg("Reset dictionary to default starter rules.");
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="flex items-center justify-between px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        {/* Left: Rules Table */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-950/60">
              {(["all", "learned", "manual", "core"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    filter === tab
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  {tab === "all" ? "All" : tab[0].toUpperCase() + tab.slice(1)}{" "}
                  <span className="font-mono tabular-nums text-[11px] opacity-70">
                    {counts[tab]}
                  </span>
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[180px] max-w-[260px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter rules..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">Trigger</th>
                  <th className="py-2.5 px-4">Replacement</th>
                  <th className="py-2.5 px-4">Source</th>
                  <th className="py-2.5 px-4 text-right">Uses</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredRules.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-10 px-4 text-center text-xs text-slate-500 dark:text-slate-400"
                    >
                      No rules match your current filter. Try clearing search or add a new rule on the right.
                    </td>
                  </tr>
                ) : (
                  filteredRules.map((rule) => (
                    <tr
                      key={rule.typo}
                      className="h-10 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2 px-4 font-mono text-xs text-slate-600 dark:text-slate-400">
                        {rule.typo}
                      </td>
                      <td className="py-2 px-4 font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                        {rule.replacement}
                      </td>
                      <td className="py-2 px-4 text-xs text-slate-500 dark:text-slate-400">
                        {rule.source === "learned"
                          ? "Learned"
                          : rule.source === "manual"
                            ? "Custom"
                            : "Built-in"}
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                        {rule.count}
                      </td>
                      <td className="py-2 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteRule(rule.typo)}
                          title={`Delete ${rule.typo}`}
                          className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Add Rule + Ignore List + Live Lookup Tester */}
        <div className="space-y-4">
          <form
            onSubmit={handleAddRule}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Add custom rule or shortcut
            </h2>
            <div className="space-y-2">
              <input
                type="text"
                value={newTypo}
                onChange={(e) => setNewTypo(e.target.value)}
                placeholder="Typo or shortcut (e.g. brb)"
                className="w-full px-3 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
              <input
                type="text"
                value={newReplacement}
                onChange={(e) => setNewReplacement(e.target.value)}
                placeholder="Replacement (e.g. be right back)"
                className="w-full px-3 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
            {formError && <p className="text-xs text-red-600 dark:text-red-400">{formError}</p>}
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-indigo-600 text-white hover:bg-slate-800 dark:hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Save rule
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Live autoTrie probe
            </h2>
            <input
              type="text"
              value={probeWord}
              onChange={(e) => setProbeWord(e.target.value)}
              placeholder="Test any typo or prefix..."
              className="w-full px-3 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            {probeResults.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No correction or prefix candidates found.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {probeResults.map((cand, i) => (
                  <li key={cand.word + i} className="py-1.5 flex items-center justify-between text-xs">
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                      {cand.word}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {cand.reason}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Ignore list
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Words here are never auto-corrected—useful for project names, libraries, or usernames.
            </p>
            <form onSubmit={handleIgnoreSubmit} className="flex gap-2">
              <input
                type="text"
                value={newIgnore}
                onChange={(e) => setNewIgnore(e.target.value)}
                placeholder="Add word..."
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                Add
              </button>
            </form>
            <div className="flex flex-wrap gap-x-3 gap-y-1.5 pt-1">
              {ignorePatterns.length === 0 ? (
                <span className="text-xs text-slate-400">No ignored words.</span>
              ) : (
                ignorePatterns.map((word) => (
                  <span
                    key={word}
                    className="inline-flex items-center gap-1 text-xs font-mono text-slate-700 dark:text-slate-300"
                  >
                    {word}
                    <button
                      type="button"
                      onClick={() => onRemoveIgnore(word)}
                      aria-label={`Remove ${word} from ignore list`}
                      className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
