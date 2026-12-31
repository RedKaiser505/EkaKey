import React from "react";
import { RotateCcw, Trash2, ShieldCheck, AlertTriangle } from "lucide-react";
import type { EngineMode, EngineSettings, ShieldMetrics } from "../types/ekakey";

interface ShieldViewProps {
  settings: EngineSettings;
  metrics: ShieldMetrics;
  cacheSize: number;
  cooldownSecLeft: number;
  onUpdateSettings: (patch: Partial<EngineSettings>) => void;
  onClearCache: () => void;
  onResetCircuit: () => void;
}

export const ShieldView: React.FC<ShieldViewProps> = ({
  settings,
  metrics,
  cacheSize,
  cooldownSecLeft,
  onUpdateSettings,
  onClearCache,
  onResetCircuit,
}) => {
  const modeCards: Array<{
    id: EngineMode;
    title: string;
    latency: string;
    quota: string;
    summary: string;
  }> = [
    {
      id: "hybrid",
      title: "Hybrid (Recommended)",
      latency: "< 2ms local · ~400ms AI",
      quota: "Low API usage",
      summary:
        "Resolves typos, transpositions, and learned habits synchronously inside the browser autoTrie. Calls Gemini only on explicit request or after an idle pause when text changed.",
    },
    {
      id: "offline",
      title: "Offline Trie Only",
      latency: "< 2ms always",
      quota: "Zero API calls",
      summary:
        "100% local dictionary, Damerau-Levenshtein fuzzy matcher, and backspace-learning loop. Immune to network issues, API quotas, and latency spikes.",
    },
    {
      id: "ai",
      title: "AI Context Rewrite",
      latency: "Debounced / manual",
      quota: "Guarded by shield",
      summary:
        "Disables automatic spacebar word snapping so you can rely on contextual grammar, homophones (their/there, affect/effect), and tone rewriting—still capped by the token bucket.",
    },
  ];

  const isCoolingDown = cooldownSecLeft > 0;
  const bucketPercent = Math.max(
    0,
    Math.min(100, Math.round((metrics.tokensRemaining / settings.maxRequestsPerMinute) * 100))
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          Engine &amp; Rate-Limit Shield
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Configure how EkaKey routes corrections between the zero-latency local Trie and optional AI context rewriting—without triggering API rate limits.
        </p>
      </div>

      {/* Mode Selection Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {modeCards.map((card) => {
          const active = settings.mode === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onUpdateSettings({ mode: card.id })}
              className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                active
                  ? "border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/25"
                  : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {card.title}
                </h2>
                {active && (
                  <span className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                    Active
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs font-mono text-slate-500 dark:text-slate-400">
                {card.latency} · {card.quota}
              </div>
              <p className="mt-2.5 text-xs leading-5 text-slate-600 dark:text-slate-400">
                {card.summary}
              </p>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        {/* Left: Settings Controls */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="p-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Auto-correct on Space &amp; punctuation
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Replace typos synchronously when you end a word (Hybrid and Offline modes).
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoCorrectOnSpace}
              onChange={(e) => onUpdateSettings({ autoCorrectOnSpace: e.target.checked })}
              className="h-4 w-4 accent-indigo-600 cursor-pointer"
            />
          </div>

          <div className="p-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Visual typing FX feedback
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Show subtle correction and learned-rule flashes inside the editor.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.visualFx}
              onChange={(e) => onUpdateSettings({ visualFx: e.target.checked })}
              className="h-4 w-4 accent-indigo-600 cursor-pointer"
            />
          </div>

          <div className="p-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Soft audio cue
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Subtle Web Audio tick when a word is auto-corrected or newly learned.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.soundCue}
              onChange={(e) => onUpdateSettings({ soundCue: e.target.checked })}
              className="h-4 w-4 accent-indigo-600 cursor-pointer"
            />
          </div>

          <div className="p-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Automatic idle AI check
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Off by default to keep API usage near zero. When on, checks only after a typing pause on changed text.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoAiOnIdle}
              onChange={(e) => onUpdateSettings({ autoAiOnIdle: e.target.checked })}
              className="h-4 w-4 accent-indigo-600 cursor-pointer"
            />
          </div>

          <div className="p-4 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Client token-bucket cap
              </span>
              <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                {settings.maxRequestsPerMinute} req / min
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={20}
              step={1}
              value={settings.maxRequestsPerMinute}
              onChange={(e) => onUpdateSettings({ maxRequestsPerMinute: Number(e.target.value) })}
              className="w-full accent-indigo-600 cursor-pointer"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Smooths bursts before requests reach the server proxy (server also enforces a 12 req/min cap).
            </p>
          </div>

          <div className="p-4 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Idle debounce window
              </span>
              <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                {(settings.aiAutoDebounceMs / 1000).toFixed(1)}s
              </span>
            </div>
            <input
              type="range"
              min={600}
              max={3000}
              step={200}
              value={settings.aiAutoDebounceMs}
              onChange={(e) => onUpdateSettings({ aiAutoDebounceMs: Number(e.target.value) })}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </div>
        </div>

        {/* Right: Live Shield State */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live shield state
              </h2>
              <span
                className={`inline-flex items-center gap-1 text-xs font-medium ${
                  isCoolingDown
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-emerald-700 dark:text-emerald-400"
                }`}
              >
                {isCoolingDown ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Cooldown ({cooldownSecLeft}s)
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Ready
                  </>
                )}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>Token bucket</span>
                <span className="font-mono tabular-nums">
                  {metrics.tokensRemaining} / {settings.maxRequestsPerMinute}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    bucketPercent < 25 ? "bg-amber-500" : "bg-indigo-600"
                  }`}
                  style={{ width: `${bucketPercent}%` }}
                />
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Local Trie fixes</dt>
                <dd className="mt-0.5 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics.localHits}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Cached sentences</dt>
                <dd className="mt-0.5 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {cacheSize}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">AI cache hits</dt>
                <dd className="mt-0.5 text-base font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {metrics.aiCacheHits}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Blocked / throttled</dt>
                <dd className="mt-0.5 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics.throttledCount + metrics.aiCallsBlocked}
                </dd>
              </div>
            </dl>

            <div className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={onClearCache}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear cache
              </button>
              <button
                type="button"
                onClick={onResetCircuit}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset shield
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              5-layer request guard
            </h2>
            <pre className="text-[11px] leading-5 font-mono text-slate-600 dark:text-slate-300 overflow-x-auto">
{`Keystroke
  └─▶ 1. Local autoTrie (<2ms, free)
         │
         ▼ (only on idle/manual AI)
      2. LRU Sentence Cache (0 calls)
         │ miss
         ▼
      3. AbortController (cancels stale)
         │ latest only
         ▼
      4. Client + Server Token Bucket
         │ allowed
         ▼
      5. Gemini Proxy + 429 Circuit
         └─▶ On 429: cooldown + Trie`}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
