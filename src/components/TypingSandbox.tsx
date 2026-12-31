import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RotateCcw,
  Sparkles,
  Undo2,
  Check,
  X,
  Ban,
  AlertTriangle,
  ShieldCheck,
  CornerDownLeft,
  Keyboard,
} from "lucide-react";
import { EDITOR_PRESETS, SAMPLE_TYPO_SNIPPETS } from "../data/dictionarySeed";
import type { AutoTrie } from "../engine/autoTrie";
import { playCue } from "../engine/soundCue";
import type {
  AiRewriteChange,
  AiRewriteResponse,
  CorrectionEvent,
  CorrectionRule,
  EngineMode,
  EngineSettings,
  LastCorrectionSnapshot,
  ShieldMetrics,
  TrieCandidate,
} from "../types/ekakey";

interface TypingSandboxProps {
  trie: AutoTrie;
  rules: CorrectionRule[];
  settings: EngineSettings;
  metrics: ShieldMetrics;
  history: CorrectionEvent[];
  cooldownSecLeft: number;
  aiLoading: boolean;
  aiSuggestion: { response: AiRewriteResponse; sourceText: string } | null;
  aiNotice: { type: "error" | "cooldown" | "cache"; message: string } | null;
  onUpdateSettings: (patch: Partial<EngineSettings>) => void;
  onLocalCorrection: (original: string, replacement: string, source: string) => void;
  onLearnRule: (typo: string, replacement: string) => void;
  onAddIgnore: (word: string) => void;
  onTriggerAiRewrite: (text: string, manual: boolean) => void;
  onAcceptAiSuggestion: (correctedText: string, changes: AiRewriteChange[]) => void;
  onDismissAiSuggestion: () => void;
  onUndoHistoryItem: (event: CorrectionEvent) => void;
}

const BOUNDARY_CHARS = new Set([" ", ".", ",", "!", "?", ";", ":", "\n"]);

function extractCurrentWord(value: string, cursor: number): { word: string; start: number } | null {
  const before = value.slice(0, cursor);
  const match = before.match(/([A-Za-z']+)$/);
  if (!match) return null;
  return {
    word: match[1],
    start: cursor - match[1].length,
  };
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export const TypingSandbox: React.FC<TypingSandboxProps> = ({
  trie,
  rules,
  settings,
  metrics,
  history,
  cooldownSecLeft,
  aiLoading,
  aiSuggestion,
  aiNotice,
  onUpdateSettings,
  onLocalCorrection,
  onLearnRule,
  onAddIgnore,
  onTriggerAiRewrite,
  onAcceptAiSuggestion,
  onDismissAiSuggestion,
  onUndoHistoryItem,
}) => {
  const [presetId, setPresetId] = useState<"email" | "chat" | "markdown" | "blank">("email");
  const [text, setText] = useState<string>(EDITOR_PRESETS[0].initialText);
  const [cursorPos, setCursorPos] = useState<number>(EDITOR_PRESETS[0].initialText.length);
  const [fxBanner, setFxBanner] = useState<{ label: string; kind: "correct" | "learn" | "info" } | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<LastCorrectionSnapshot | null>(null);
  const [selectedHudIndex, setSelectedHudIndex] = useState<number>(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fxTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const lastAiCheckedTextRef = useRef<string>("");

  const activePreset = EDITOR_PRESETS.find((p) => p.id === presetId) ?? EDITOR_PRESETS[0];

  const rulesMap = useMemo(() => {
    const map = new Map<string, CorrectionRule>();
    for (const r of rules) {
      map.set(r.typo.toLowerCase(), r);
    }
    return map;
  }, [rules]);

  const ignoreSet = useMemo(() => {
    return new Set(settings.ignorePatterns.map((p) => p.toLowerCase()));
  }, [settings.ignorePatterns]);

  const currentWordInfo = useMemo(() => {
    return extractCurrentWord(text, cursorPos);
  }, [text, cursorPos]);

  const hudCandidates: TrieCandidate[] = useMemo(() => {
    if (!settings.enabled || !currentWordInfo) return [];
    if (settings.mode === "ai") return [];
    return trie.getHudCandidates(currentWordInfo.word, rulesMap, ignoreSet, 4);
  }, [settings.enabled, settings.mode, currentWordInfo, trie, rulesMap, ignoreSet]);

  useEffect(() => {
    setSelectedHudIndex(0);
  }, [currentWordInfo?.word]);

  const flash = useCallback(
    (label: string, kind: "correct" | "learn" | "info") => {
      if (!settings.visualFx && kind !== "info") return;
      setFxBanner({ label, kind });
      if (fxTimerRef.current) window.clearTimeout(fxTimerRef.current);
      fxTimerRef.current = window.setTimeout(() => setFxBanner(null), 1800);
    },
    [settings.visualFx]
  );

  // Sync undo after AI suggestion is accepted
  const applyAiText = useCallback(
    (nextText: string, changes: AiRewriteChange[]) => {
      setText(nextText);
      setCursorPos(nextText.length);
      lastAiCheckedTextRef.current = nextText.trim();
      onAcceptAiSuggestion(nextText, changes);
      flash(`AI applied ${changes.length} edit${changes.length === 1 ? "" : "s"}`, "correct");
      if (settings.soundCue) playCue("correct");
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(nextText.length, nextText.length);
        }
      });
    },
    [onAcceptAiSuggestion, flash, settings.soundCue]
  );

  // Optional debounced idle AI check (never runs on every keystroke)
  useEffect(() => {
    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (!settings.enabled || settings.mode === "offline" || !settings.autoAiOnIdle) return;
    const trimmed = text.trim();
    if (!trimmed || trimmed === lastAiCheckedTextRef.current) return;
    if (countWords(trimmed) < settings.minWordsForAi) return;
    if (cooldownSecLeft > 0) return;

    idleTimerRef.current = window.setTimeout(() => {
      lastAiCheckedTextRef.current = trimmed;
      onTriggerAiRewrite(trimmed, false);
    }, settings.aiAutoDebounceMs);

    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [
    text,
    settings.enabled,
    settings.mode,
    settings.autoAiOnIdle,
    settings.aiAutoDebounceMs,
    settings.minWordsForAi,
    cooldownSecLeft,
    onTriggerAiRewrite,
  ]);

  const applyCandidate = useCallback(
    (candidate: TrieCandidate) => {
      if (!currentWordInfo || !textareaRef.current) return;
      const before = text.slice(0, currentWordInfo.start);
      const after = text.slice(cursorPos);
      const spacer = after.startsWith(" ") ? "" : " ";
      const nextValue = before + candidate.word + spacer + after;
      const nextCursor = before.length + candidate.word.length + spacer.length;
      setText(nextValue);
      setCursorPos(nextCursor);
      setUndoSnapshot({
        originalTyped: currentWordInfo.word,
        appliedReplacement: candidate.word,
        wordEndIndex: before.length + candidate.word.length,
        timestamp: Date.now(),
      });
      onLocalCorrection(currentWordInfo.word, candidate.word, candidate.reason);
      flash(`${currentWordInfo.word} → ${candidate.word}`, "correct");
      if (settings.soundCue) playCue("correct");
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(nextCursor, nextCursor);
        }
      });
    },
    [currentWordInfo, text, cursorPos, onLocalCorrection, flash, settings.soundCue]
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = event.currentTarget;
    const pos = el.selectionStart ?? text.length;

    // Tab accepts top floating HUD suggestion
    if (event.key === "Tab" && hudCandidates.length > 0 && settings.enabled) {
      event.preventDefault();
      applyCandidate(hudCandidates[selectedHudIndex] ?? hudCandidates[0]);
      return;
    }

    if (event.key === "Escape" && aiSuggestion) {
      event.preventDefault();
      onDismissAiSuggestion();
      return;
    }

    if (!settings.enabled || !settings.autoCorrectOnSpace || settings.mode === "ai") return;
    if (el.selectionStart !== el.selectionEnd) return;
    if (!BOUNDARY_CHARS.has(event.key)) return;

    const wordInfo = extractCurrentWord(text, pos);
    if (!wordInfo) return;

    const { word, start } = wordInfo;

    // Adaptive Backspace-Learning check (EkaKey signature loop)
    if (
      undoSnapshot &&
      Date.now() - undoSnapshot.timestamp < 12000 &&
      Math.abs(pos - undoSnapshot.wordEndIndex) <= 6
    ) {
      const lowerNew = word.toLowerCase();
      const lowerOrig = undoSnapshot.originalTyped.toLowerCase();
      const lowerApplied = undoSnapshot.appliedReplacement.toLowerCase();
      if (lowerNew !== lowerApplied && lowerNew !== lowerOrig && lowerNew.length >= 2) {
        onLearnRule(undoSnapshot.originalTyped, word);
        flash(`Learned: ${undoSnapshot.originalTyped} → ${word}`, "learn");
        if (settings.soundCue) playCue("learn");
        setUndoSnapshot(null);
        return;
      }
    }

    const match = trie.findBestCorrection(word, rulesMap, ignoreSet);
    if (!match) return;

    event.preventDefault();
    const insertChar = event.key === "Enter" ? "\n" : event.key;
    const before = text.slice(0, start);
    const after = text.slice(pos);
    const nextValue = before + match.replacement + insertChar + after;
    const nextCursor = before.length + match.replacement.length + insertChar.length;

    setText(nextValue);
    setCursorPos(nextCursor);
    setUndoSnapshot({
      originalTyped: word,
      appliedReplacement: match.replacement,
      wordEndIndex: before.length + match.replacement.length,
      timestamp: Date.now(),
    });
    const sourceLabel =
      match.source === "learned"
        ? "Learned habit"
        : match.source === "manual"
          ? "Custom rule"
          : match.source === "fuzzy"
            ? `Fuzzy (dist ${match.distance})`
            : "Core rule";
    onLocalCorrection(word, match.replacement, sourceLabel);
    flash(`${word} → ${match.replacement}`, "correct");
    if (settings.soundCue) playCue("correct");

    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleInsertSnippet = (snippet: string) => {
    const el = textareaRef.current;
    const prefix = text.length > 0 && !text.endsWith(" ") && !text.endsWith("\n") ? " " : "";
    const nextText = text + prefix + snippet;
    setText(nextText);
    setCursorPos(nextText.length);
    flash("Snippet added — press Space after any typo or run AI Check", "info");
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(nextText.length, nextText.length);
      }
    });
  };

  const handleSwitchPreset = (id: "email" | "chat" | "markdown" | "blank") => {
    const preset = EDITOR_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setPresetId(id);
    setText(preset.initialText);
    setCursorPos(preset.initialText.length);
    setUndoSnapshot(null);
    lastAiCheckedTextRef.current = "";
    onDismissAiSuggestion();
  };

  const handleUndoClick = (ev: CorrectionEvent) => {
    // Best-effort revert of latest matching replacement inside text
    const idx = text.lastIndexOf(ev.replacement);
    if (idx !== -1) {
      const next = text.slice(0, idx) + ev.original + text.slice(idx + ev.replacement.length);
      setText(next);
      setCursorPos(idx + ev.original.length);
      flash(`Reverted ${ev.replacement} → ${ev.original}`, "info");
    }
    onUndoHistoryItem(ev);
  };

  const wordCount = countWords(text);
  const modeOptions: Array<{ id: EngineMode; label: string; desc: string }> = [
    { id: "hybrid", label: "Hybrid", desc: "Local Trie + idle/manual AI" },
    { id: "offline", label: "Offline Trie", desc: "Zero API calls" },
    { id: "ai", label: "AI Rewrite", desc: "Context & grammar focus" },
  ];

  return (
    <div className="space-y-6">
      {/* Intro & Mode Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Typing Sandbox
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Test EkaKey’s local <code className="text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">autoTrie</code> corrections, backspace-learning loop, and rate-limit-shielded AI rewrites directly inside simulated web editors.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {modeOptions.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onUpdateSettings({ mode: m.id })}
                title={m.desc}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  settings.mode === m.id
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split: Simulated Web Editor + Side Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        {/* Left: Simulated Host Editor */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {/* Simulated browser tab strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80">
              <div className="flex items-center gap-1 overflow-x-auto">
                {EDITOR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSwitchPreset(preset.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      presetId === preset.id
                        ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                <span>{activePreset.hostLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{wordCount} words</span>
              </div>
            </div>

            {/* Editor Surface */}
            <div className="relative p-4 sm:p-5">
              <textarea
                ref={textareaRef}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setCursorPos(e.target.selectionStart ?? e.target.value.length);
                }}
                onKeyDown={handleKeyDown}
                onClick={(e) => setCursorPos(e.currentTarget.selectionStart ?? 0)}
                onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart ?? 0)}
                placeholder={activePreset.placeholder}
                rows={9}
                spellCheck={false}
                className="w-full resize-y bg-transparent text-[15px] leading-7 font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                aria-label="EkaKey simulated web editor"
              />

              {/* Visual FX Toast Overlay */}
              {fxBanner && (
                <div
                  key={fxBanner.label}
                  className={`animate-ekakey-pop absolute top-4 right-4 px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm pointer-events-none ${
                    fxBanner.kind === "learn"
                      ? "bg-emerald-700 text-white"
                      : fxBanner.kind === "correct"
                        ? "bg-slate-900 dark:bg-indigo-600 text-white"
                        : "bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  }`}
                >
                  {fxBanner.label}
                </div>
              )}
            </div>

            {/* Floating Caret Suggestion HUD Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 min-h-[48px]">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {!settings.enabled ? (
                  <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Keyboard className="w-3.5 h-3.5" />
                    Paused — press <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">Ctrl+Alt+D</kbd> to resume
                  </span>
                ) : hudCandidates.length > 0 ? (
                  <>
                    <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      Tab to accept:
                    </span>
                    {hudCandidates.map((cand, idx) => (
                      <button
                        key={cand.word + idx}
                        type="button"
                        onClick={() => applyCandidate(cand)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          idx === selectedHudIndex
                            ? "bg-slate-900 text-white dark:bg-indigo-600"
                            : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                        }`}
                      >
                        <span>{cand.word}</span>
                        <span
                          className={`text-[11px] font-sans ${
                            idx === selectedHudIndex
                              ? "text-slate-300 dark:text-indigo-100"
                              : "text-slate-400 dark:text-slate-500"
                          }`}
                        >
                          {cand.reason}
                        </span>
                      </button>
                    ))}
                  </>
                ) : settings.mode === "ai" ? (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    AI Rewrite mode active — local typo snapping disabled. Use “Check with AI” for contextual edits.
                  </span>
                ) : (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {currentWordInfo
                      ? `Tracking "${currentWordInfo.word}" — press Space to check against ${trie.size()} words`
                      : "Start typing a misspelled word (e.g. teh, recieve, definately) and press Space."}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setText("");
                    setCursorPos(0);
                    setUndoSnapshot(null);
                    onDismissAiSuggestion();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Clear
                </button>
                <button
                  type="button"
                  disabled={settings.mode === "offline" || aiLoading || !text.trim() || cooldownSecLeft > 0}
                  onClick={() => {
                    lastAiCheckedTextRef.current = text.trim();
                    onTriggerAiRewrite(text, true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiLoading
                    ? "Checking..."
                    : cooldownSecLeft > 0
                      ? `Cooldown (${cooldownSecLeft}s)`
                      : "Check with AI"}
                </button>
              </div>
            </div>
          </div>

          {/* Sample Typo Quick-Inserters & Tone Control */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">Try inserting:</span>
              {SAMPLE_TYPO_SNIPPETS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => handleInsertSnippet(sample.text)}
                  className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {sample.label}
                </button>
              ))}
            </div>

            {settings.mode !== "offline" && (
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <label htmlFor="ai-tone-select">Tone:</label>
                <select
                  id="ai-tone-select"
                  value={settings.aiTone}
                  onChange={(e) =>
                    onUpdateSettings({ aiTone: e.target.value as EngineSettings["aiTone"] })
                  }
                  className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                >
                  <option value="natural">Natural</option>
                  <option value="concise">Concise</option>
                  <option value="formal">Formal</option>
                </select>
              </div>
            )}
          </div>

          {/* AI Notice / Rate-Limit Shield Banner */}
          {aiNotice && (
            <div
              className={`flex items-start gap-2.5 px-4 py-3 rounded-lg border text-xs ${
                aiNotice.type === "error"
                  ? "border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 text-red-800 dark:text-red-300"
                  : aiNotice.type === "cooldown"
                    ? "border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300"
                    : "border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300"
              }`}
            >
              {aiNotice.type === "cache" ? (
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-5">{aiNotice.message}</span>
            </div>
          )}

          {/* AI Contextual Suggestion Diff Panel */}
          {aiLoading && !aiSuggestion && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 animate-pulse">
              <div className="h-3.5 w-40 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-4 w-3/4 rounded bg-slate-100 dark:bg-slate-800/70" />
            </div>
          )}

          {aiSuggestion && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-white dark:bg-slate-900 overflow-hidden animate-ekakey-pop">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-indigo-50/50 dark:bg-indigo-950/30">
                <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                    AI Context Suggestion
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {aiSuggestion.response.changes.length} edit
                    {aiSuggestion.response.changes.length === 1 ? "" : "s"}
                  </span>
                  {aiSuggestion.response.cached && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-700 dark:text-emerald-400">Served from cache</span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onDismissAiSuggestion}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Dismiss
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyAiText(aiSuggestion.response.correctedText, aiSuggestion.response.changes)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Apply rewrite
                  </button>
                </div>
              </div>

              <div className="p-4 space-y-3">
                <p className="text-sm font-mono leading-6 text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                  {aiSuggestion.response.correctedText}
                </p>

                {aiSuggestion.response.changes.length > 0 ? (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    {aiSuggestion.response.changes.map((chg, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-baseline gap-2 text-xs text-slate-600 dark:text-slate-400"
                      >
                        <span className="font-mono line-through text-red-600 dark:text-red-400">
                          {chg.original}
                        </span>
                        <span aria-hidden="true">→</span>
                        <span className="font-mono font-medium text-emerald-700 dark:text-emerald-400">
                          {chg.revised}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{chg.reason}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No grammar or contextual edits needed.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Compact Real Counters Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Local Trie fixes</div>
              <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {metrics.localHits}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">AI cache hits</div>
              <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {metrics.aiCacheHits}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">AI calls sent</div>
              <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {metrics.aiCallsSent}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Bucket quota left</div>
              <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {metrics.tokensRemaining}
                <span className="text-xs font-normal text-slate-400 dark:text-slate-500">
                  /{settings.maxRequestsPerMinute}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Rail: Backspace-Learning Tip + Live Correction History */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              How adaptive learning works
            </h2>
            <p className="text-xs leading-5 text-slate-600 dark:text-slate-400">
              Type a word and hit <span className="font-mono text-slate-800 dark:text-slate-200">Space</span>. If EkaKey changes it and you press <span className="font-mono text-slate-800 dark:text-slate-200">Backspace</span>, type your preferred word, and hit <span className="font-mono text-slate-800 dark:text-slate-200">Space</span> again, the pair is saved locally to your <code className="text-[11px]">autoTrie</code>.
            </p>
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <CornerDownLeft className="w-3.5 h-3.5" />
                Toggle anywhere
              </span>
              <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                Ctrl + Alt + D
              </kbd>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recent edits
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {history.length}
              </span>
            </div>

            {history.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 leading-5">
                No edits logged yet. Type a typo like <code className="font-mono">teh</code> or <code className="font-mono">recieve</code> and press Space to see instant replacements here.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                {history.slice(0, 18).map((ev) => (
                  <li key={ev.id} className="px-4 py-2.5 flex items-start justify-between gap-2 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
                        <span className="text-slate-500 dark:text-slate-400 line-through truncate max-w-[90px]">
                          {ev.original}
                        </span>
                        <span className="text-slate-400" aria-hidden="true">→</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[110px]">
                          {ev.replacement}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {ev.source}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleUndoClick(ev)}
                        title="Undo replacement"
                        className="p-1 rounded text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onAddIgnore(ev.original);
                          flash(`Ignored "${ev.original}"`, "info");
                        }}
                        title="Ignore this word"
                        className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
