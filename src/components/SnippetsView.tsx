import React, { useMemo, useState } from "react";
import { Plus, Trash2, Search, Copy, Check, RotateCcw } from "lucide-react";
import { applyBuiltins, extractCustomPlaceholders } from "../engine/snippetEngine";
import type {
  GlossaryCategory,
  GlossaryEntry,
  SnippetCategory,
  SnippetTemplate,
} from "../types/ekakey";

interface SnippetsViewProps {
  snippets: SnippetTemplate[];
  glossary: GlossaryEntry[];
  onSaveSnippet: (snippet: Omit<SnippetTemplate, "id" | "count" | "updatedAt">, editId?: string) => void;
  onDeleteSnippet: (id: string) => void;
  onResetSnippets: () => void;
  onAddGlossary: (entry: Omit<GlossaryEntry, "id">) => void;
  onDeleteGlossary: (id: string) => void;
  onResetGlossary: () => void;
}

const SNIPPET_CATEGORIES: Array<{ id: SnippetCategory; label: string }> = [
  { id: "macro", label: "Macro" },
  { id: "scene", label: "Scene beat" },
  { id: "dialogue", label: "Dialogue" },
  { id: "glossary", label: "Lore card" },
];

const GLOSSARY_CATEGORIES: Array<{ id: GlossaryCategory; label: string }> = [
  { id: "character", label: "Character" },
  { id: "realm", label: "Realm" },
  { id: "sect", label: "Sect / Faction" },
  { id: "item", label: "Item / Pill" },
];

export const SnippetsView: React.FC<SnippetsViewProps> = ({
  snippets,
  glossary,
  onSaveSnippet,
  onDeleteSnippet,
  onResetSnippets,
  onAddGlossary,
  onDeleteGlossary,
  onResetGlossary,
}) => {
  const [tab, setTab] = useState<"snippets" | "glossary">("snippets");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [trigger, setTrigger] = useState(";new");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<SnippetCategory>("macro");
  const [body, setBody] = useState("");
  const [snippetError, setSnippetError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [term, setTerm] = useState("");
  const [gCat, setGCat] = useState<GlossaryCategory>("character");
  const [note, setNote] = useState("");
  const [glossaryError, setGlossaryError] = useState<string | null>(null);

  const filteredSnippets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snippets
      .filter((s) =>
        q
          ? s.trigger.toLowerCase().includes(q) ||
            s.title.toLowerCase().includes(q) ||
            s.body.toLowerCase().includes(q)
          : true
      )
      .sort((a, b) => b.count - a.count || a.trigger.localeCompare(b.trigger));
  }, [snippets, search]);

  const filteredGlossary = useMemo(() => {
    const q = search.trim().toLowerCase();
    return glossary.filter((g) =>
      q
        ? g.term.toLowerCase().includes(q) ||
          g.note.toLowerCase().includes(q) ||
          g.category.toLowerCase().includes(q)
        : true
    );
  }, [glossary, search]);

  const detectedPlaceholders = useMemo(() => extractCustomPlaceholders(body), [body]);

  const handleLoadForEdit = (s: SnippetTemplate) => {
    setEditingId(s.id);
    setTrigger(s.trigger);
    setTitle(s.title);
    setCategory(s.category);
    setBody(s.body);
    setSnippetError(null);
  };

  const resetSnippetForm = () => {
    setEditingId(null);
    setTrigger(";");
    setTitle("");
    setCategory("macro");
    setBody("");
    setSnippetError(null);
  };

  const handleSubmitSnippet = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTrigger = trigger.trim();
    const cleanTitle = title.trim();
    if (!cleanTrigger || !/^[;/!][a-zA-Z0-9_-]+$/.test(cleanTrigger)) {
      setSnippetError("Trigger must start with ;, /, or ! followed by letters or numbers (e.g. ;stat).");
      return;
    }
    if (!cleanTitle) {
      setSnippetError("Give this snippet a short label.");
      return;
    }
    if (!body.trim()) {
      setSnippetError("Enter the expanded template text.");
      return;
    }
    const duplicate = snippets.find(
      (s) => s.trigger.toLowerCase() === cleanTrigger.toLowerCase() && s.id !== editingId
    );
    if (duplicate) {
      setSnippetError(`Trigger "${cleanTrigger}" is already used by "${duplicate.title}".`);
      return;
    }
    onSaveSnippet(
      { trigger: cleanTrigger, title: cleanTitle, category, body },
      editingId ?? undefined
    );
    resetSnippetForm();
  };

  const handleInsertToken = (token: string) => {
    setBody((prev) => `${prev}${prev.endsWith(" ") || prev.endsWith("\n") || !prev ? "" : " "}{${token}}`);
  };

  const handleCopySnippet = async (s: SnippetTemplate) => {
    try {
      await navigator.clipboard.writeText(applyBuiltins(s.body));
      setCopiedId(s.id);
      window.setTimeout(() => setCopiedId(null), 1200);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmitGlossary = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTerm = term.trim();
    const cleanNote = note.trim();
    if (!cleanTerm) {
      setGlossaryError("Enter a canonical name or term.");
      return;
    }
    if (!cleanNote) {
      setGlossaryError("Add a short note so AI Write Assist keeps it consistent.");
      return;
    }
    onAddGlossary({ term: cleanTerm, category: gCat, note: cleanNote });
    setTerm("");
    setNote("");
    setGlossaryError(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Snippets &amp; Lore Glossary
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Create multi-line text-expander macros with <code className="text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{`{placeholders}`}</code> (triggered by <code className="text-xs">;</code>, <code className="text-xs">/</code>, or <code className="text-xs">!</code>) and keep canonical story terms consistent for AI Write Assist.
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTab("snippets");
              setSearch("");
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              tab === "snippets"
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            Snippet Templates ({snippets.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("glossary");
              setSearch("");
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              tab === "glossary"
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            Lore Glossary ({glossary.length})
          </button>
        </div>
      </div>

      {tab === "snippets" ? (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
          {/* Left: Template List */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search triggers or text..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>
              <button
                type="button"
                onClick={onResetSnippets}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset defaults
              </button>
            </div>

            {filteredSnippets.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No snippet templates match your search.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredSnippets.map((s) => {
                  const vars = extractCustomPlaceholders(s.body);
                  return (
                    <div
                      key={s.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-400">
                                {s.trigger}
                              </span>
                              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                              <span className="text-slate-500 dark:text-slate-400 capitalize">
                                {s.category}
                              </span>
                            </div>
                            <h2 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {s.title}
                            </h2>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopySnippet(s)}
                              title="Copy expanded text"
                              className="p-1 rounded text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {copiedId === s.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteSnippet(s.id)}
                              title={`Delete ${s.trigger}`}
                              className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <pre className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 text-xs font-mono leading-5 text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words max-h-32 overflow-y-auto">
                          {s.body}
                        </pre>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="truncate font-mono">
                          {vars.length > 0 ? `Fields: ${vars.join(", ")}` : "Instant expand"}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleLoadForEdit(s)}
                          className="font-sans font-medium text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Create / Edit Snippet Form */}
          <form
            onSubmit={handleSubmitSnippet}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5 sticky top-20"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {editingId ? "Edit snippet template" : "New snippet template"}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={resetSnippetForm}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-xs text-slate-500 dark:text-slate-400">Trigger</label>
                <input
                  type="text"
                  value={trigger}
                  onChange={(e) => setTrigger(e.target.value)}
                  placeholder=";stat"
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500 dark:text-slate-400">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SnippetCategory)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                >
                  {SNIPPET_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-500 dark:text-slate-400">Label</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Cultivation Realm Card"
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs text-slate-500 dark:text-slate-400">Template body</label>
                <div className="flex items-center gap-1.5">
                  {["name", "realm", "date", "time"].map((tok) => (
                    <button
                      key={tok}
                      type="button"
                      onClick={() => handleInsertToken(tok)}
                      className="text-[11px] font-mono text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      +{tok}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={5}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={"[Name: {name}]\n[Realm: {realm}]\nUpdated {date}"}
                className="w-full px-3 py-2 text-xs font-mono leading-5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 resize-y"
              />
              {detectedPlaceholders.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Prompted on expand: <span className="font-mono">{detectedPlaceholders.join(", ")}</span>
                </p>
              )}
            </div>

            {snippetError && (
              <p className="text-xs text-red-600 dark:text-red-400">{snippetError}</p>
            )}

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-indigo-600 text-white hover:bg-slate-800 dark:hover:bg-indigo-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {editingId ? "Update snippet" : "Save snippet"}
            </button>
          </form>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
          {/* Left: Glossary Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search characters, realms, sects..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>
              <button
                type="button"
                onClick={onResetGlossary}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset defaults
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500 dark:text-slate-400 font-medium">
                    <th className="py-2.5 px-4">Term</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4">Continuity note</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredGlossary.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-slate-500 dark:text-slate-400">
                        No glossary entries yet. Add names, sects, or cultivation realms to protect spelling and guide AI Write Assist.
                      </td>
                    </tr>
                  ) : (
                    filteredGlossary.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {entry.term}
                        </td>
                        <td className="py-2.5 px-4 capitalize text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {entry.category}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                          {entry.note}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteGlossary(entry.id)}
                            className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title={`Remove ${entry.term}`}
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

          {/* Right: Add Glossary Entry */}
          <form
            onSubmit={handleSubmitGlossary}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Add lore term
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-5">
              Words in your glossary are protected from autocorrect and passed as compact canon context when you trigger Write Assist.
            </p>
            <input
              type="text"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Term (e.g. Golden Core)"
              className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            <select
              value={gCat}
              onChange={(e) => setGCat(e.target.value as GlossaryCategory)}
              className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              {GLOSSARY_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Short canon note for consistency..."
              className="w-full px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            {glossaryError && (
              <p className="text-xs text-red-600 dark:text-red-400">{glossaryError}</p>
            )}
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-indigo-600 text-white hover:bg-slate-800 dark:hover:bg-indigo-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Save lore term
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
