import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Keyboard,
  BookOpen,
  Shield,
  Package,
  Layers,
  Menu,
  X,
  Sun,
  Moon,
  Power,
  FileText,
} from "lucide-react";
import {
  CORE_VOCABULARY,
  DEFAULT_IGNORE_PATTERNS,
  INITIAL_RULES,
} from "./data/dictionarySeed";
import { INITIAL_GLOSSARY, INITIAL_SNIPPETS } from "./data/snippetSeed";
import { buildAutoTrie } from "./engine/autoTrie";
import { ClientRateLimitShield } from "./engine/rateLimitShield";
import { playCue } from "./engine/soundCue";
import { TypingSandbox } from "./components/TypingSandbox";
import { SnippetsView } from "./components/SnippetsView";
import { DictionaryView } from "./components/DictionaryView";
import { ShieldView } from "./components/ShieldView";
import { ExportExtensionView } from "./components/ExportExtensionView";
import { BlueprintView } from "./components/BlueprintView";
import type {
  AiRewriteChange,
  AiRewriteResponse,
  CorrectionEvent,
  CorrectionRule,
  CorrectionSource,
  EngineSettings,
  GlossaryEntry,
  NavSection,
  ShieldMetrics,
  SnippetTemplate,
  WriteAssistAction,
  WriteAssistResponse,
} from "./types/ekakey";

const STORAGE_RULES_KEY = "ekakey_studio_rules_v1";
const STORAGE_SETTINGS_KEY = "ekakey_studio_settings_v1";
const STORAGE_THEME_KEY = "ekakey_studio_theme_v1";
const STORAGE_SNIPPETS_KEY = "ekakey_studio_snippets_v1";
const STORAGE_GLOSSARY_KEY = "ekakey_studio_glossary_v1";

const DEFAULT_SETTINGS: EngineSettings = {
  enabled: true,
  mode: "hybrid",
  aiTone: "natural",
  writeAssistStyle: "xianxia",
  autoCorrectOnSpace: true,
  visualFx: true,
  soundCue: false,
  aiAutoDebounceMs: 1400,
  maxRequestsPerMinute: 8,
  autoAiOnIdle: false,
  minWordsForAi: 4,
  ignorePatterns: DEFAULT_IGNORE_PATTERNS,
};

function loadArray<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function loadInitialSettings(): EngineSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<EngineSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      ignorePatterns: Array.isArray(parsed.ignorePatterns)
        ? parsed.ignorePatterns
        : DEFAULT_IGNORE_PATTERNS,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadInitialTheme(): "light" | "dark" {
  try {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // ignore
  }
  return "light";
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Keyboard }> = [
  { id: "sandbox", label: "Typing Sandbox", icon: Keyboard },
  { id: "snippets", label: "Snippets & Lore", icon: FileText },
  { id: "dictionary", label: "autoTrie Rules", icon: BookOpen },
  { id: "shield", label: "Engine & Shield", icon: Shield },
  { id: "export", label: "MV3 Extension", icon: Package },
  { id: "blueprint", label: "Tauri Blueprint", icon: Layers },
];

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>("sandbox");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(loadInitialTheme);
  const [rules, setRules] = useState<CorrectionRule[]>(() => {
    const loaded = loadArray<CorrectionRule>(STORAGE_RULES_KEY, INITIAL_RULES);
    return loaded.length > 0 ? loaded : INITIAL_RULES;
  });
  const [snippets, setSnippets] = useState<SnippetTemplate[]>(() =>
    loadArray<SnippetTemplate>(STORAGE_SNIPPETS_KEY, INITIAL_SNIPPETS)
  );
  const [glossary, setGlossary] = useState<GlossaryEntry[]>(() =>
    loadArray<GlossaryEntry>(STORAGE_GLOSSARY_KEY, INITIAL_GLOSSARY)
  );
  const [settings, setSettings] = useState<EngineSettings>(loadInitialSettings);
  const [history, setHistory] = useState<CorrectionEvent[]>([]);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);

  const shieldRef = useRef<ClientRateLimitShield>(
    new ClientRateLimitShield(settings.maxRequestsPerMinute)
  );

  const [aiLoading, setAiLoading] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<{
    response: AiRewriteResponse;
    sourceText: string;
  } | null>(null);
  const [assistResult, setAssistResult] = useState<WriteAssistResponse | null>(null);
  const [aiNotice, setAiNotice] = useState<{
    type: "error" | "cooldown" | "cache";
    message: string;
  } | null>(null);

  const [metrics, setMetrics] = useState<ShieldMetrics>({
    localHits: 0,
    aiCacheHits: 0,
    aiCallsSent: 0,
    aiCallsBlocked: 0,
    throttledCount: 0,
    tokensRemaining: settings.maxRequestsPerMinute,
    circuitState: "closed",
    cooldownUntil: null,
    lastError: null,
    lastModel: null,
  });
  const [cooldownSecLeft, setCooldownSecLeft] = useState(0);
  const [cacheSize, setCacheSize] = useState(0);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") root.classList.add("dark");
    else root.classList.remove("dark");
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_RULES_KEY, JSON.stringify(rules));
    } catch {
      // ignore
    }
  }, [rules]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SNIPPETS_KEY, JSON.stringify(snippets));
    } catch {
      // ignore
    }
  }, [snippets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_GLOSSARY_KEY, JSON.stringify(glossary));
    } catch {
      // ignore
    }
  }, [glossary]);

  useEffect(() => {
    shieldRef.current.setMaxRpm(settings.maxRequestsPerMinute);
    setMetrics((prev) => ({
      ...prev,
      tokensRemaining: shieldRef.current.getTokensRemaining(),
    }));
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const cooldownUntil = shieldRef.current.getCooldownUntil();
      const remainingTokens = shieldRef.current.getTokensRemaining();
      const secs = cooldownUntil ? Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000)) : 0;
      setCooldownSecLeft(secs);
      setCacheSize(shieldRef.current.getCacheSize());
      setMetrics((prev) => {
        const nextState = secs > 0 ? "cooldown" : "closed";
        if (
          prev.tokensRemaining === remainingTokens &&
          prev.circuitState === nextState &&
          prev.cooldownUntil === cooldownUntil
        ) {
          return prev;
        }
        return {
          ...prev,
          tokensRemaining: remainingTokens,
          circuitState: nextState,
          cooldownUntil,
        };
      });
    }, 500);
    return () => window.clearInterval(timer);
  }, []);

  const showNotice = useCallback((msg: string) => {
    setGlobalNotice(msg);
    window.setTimeout(() => {
      setGlobalNotice((curr) => (curr === msg ? null : curr));
    }, 2000);
  }, []);

  useEffect(() => {
    const onGlobalKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.altKey && event.key.toLowerCase() === "d") {
        event.preventDefault();
        setSettings((prev) => {
          const next = !prev.enabled;
          if (prev.soundCue) playCue("toggle");
          showNotice(next ? "EkaKey enabled (Ctrl + Alt + D)" : "EkaKey paused (Ctrl + Alt + D)");
          return { ...prev, enabled: next };
        });
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, [showNotice]);

  const trie = useMemo(() => buildAutoTrie(CORE_VOCABULARY, rules), [rules]);

  const handleUpdateSettings = useCallback((patch: Partial<EngineSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleLocalCorrection = useCallback(
    (original: string, replacement: string, source: string) => {
      setMetrics((prev) => ({ ...prev, localHits: prev.localHits + 1 }));
      setRules((prev) => {
        const lower = original.toLowerCase();
        const idx = prev.findIndex((r) => r.typo.toLowerCase() === lower);
        if (idx === -1) return prev;
        const copy = [...prev];
        copy[idx] = { ...copy[idx], count: copy[idx].count + 1, updatedAt: Date.now() };
        return copy;
      });
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          original,
          replacement,
          kind: "local",
          source,
          timestamp: Date.now(),
        },
        ...prev.slice(0, 49),
      ]);
    },
    []
  );

  const handleSnippetExpanded = useCallback((snippet: SnippetTemplate, expanded: string) => {
    setMetrics((prev) => ({ ...prev, localHits: prev.localHits + 1 }));
    setSnippets((prev) =>
      prev.map((s) =>
        s.id === snippet.id ? { ...s, count: s.count + 1, updatedAt: Date.now() } : s
      )
    );
    setHistory((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        original: snippet.trigger,
        replacement: expanded.replace(/\n/g, " "),
        kind: "snippet",
        source: `Macro · ${snippet.title}`,
        timestamp: Date.now(),
      },
      ...prev.slice(0, 49),
    ]);
  }, []);

  const handleSaveSnippet = useCallback(
    (data: Omit<SnippetTemplate, "id" | "count" | "updatedAt">, editId?: string) => {
      if (editId) {
        setSnippets((prev) =>
          prev.map((s) =>
            s.id === editId ? { ...s, ...data, updatedAt: Date.now() } : s
          )
        );
        showNotice(`Updated macro ${data.trigger}`);
      } else {
        setSnippets((prev) => [
          {
            ...data,
            id: `snip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            count: 0,
            updatedAt: Date.now(),
          },
          ...prev,
        ]);
        showNotice(`Saved macro ${data.trigger}`);
      }
    },
    [showNotice]
  );

  const handleDeleteSnippet = useCallback((id: string) => {
    setSnippets((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleResetSnippets = useCallback(() => {
    setSnippets(INITIAL_SNIPPETS);
    showNotice("Reset snippet templates to defaults.");
  }, [showNotice]);

  const handleAddGlossary = useCallback(
    (entry: Omit<GlossaryEntry, "id">) => {
      setGlossary((prev) => [
        { ...entry, id: `gl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
        ...prev,
      ]);
      showNotice(`Added lore term: ${entry.term}`);
    },
    [showNotice]
  );

  const handleDeleteGlossary = useCallback((id: string) => {
    setGlossary((prev) => prev.filter((g) => g.id !== id));
  }, []);

  const handleResetGlossary = useCallback(() => {
    setGlossary(INITIAL_GLOSSARY);
    showNotice("Reset lore glossary to defaults.");
  }, [showNotice]);

  const handleAddOrUpdateRule = useCallback(
    (typo: string, replacement: string, source: CorrectionSource) => {
      const lower = typo.trim().toLowerCase();
      const rep = replacement.trim();
      if (!lower || !rep) return;
      setRules((prev) => {
        const idx = prev.findIndex((r) => r.typo.toLowerCase() === lower);
        if (idx !== -1) {
          const copy = [...prev];
          copy[idx] = {
            ...copy[idx],
            replacement: rep,
            source,
            count: copy[idx].count + 1,
            updatedAt: Date.now(),
          };
          return copy;
        }
        return [
          { typo: lower, replacement: rep, count: 1, source, updatedAt: Date.now() },
          ...prev,
        ];
      });
      if (source === "learned") {
        setHistory((prev) => [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            original: typo,
            replacement: rep,
            kind: "learned",
            source: "Learned via backspace",
            timestamp: Date.now(),
          },
          ...prev.slice(0, 49),
        ]);
      }
    },
    []
  );

  const handleDeleteRule = useCallback((typo: string) => {
    setRules((prev) => prev.filter((r) => r.typo.toLowerCase() !== typo.toLowerCase()));
  }, []);

  const handleImportRules = useCallback((incoming: CorrectionRule[]) => {
    setRules((prev) => {
      const map = new Map<string, CorrectionRule>();
      for (const r of prev) map.set(r.typo.toLowerCase(), r);
      for (const r of incoming) map.set(r.typo.toLowerCase(), r);
      return Array.from(map.values());
    });
  }, []);

  const handleResetRules = useCallback(() => {
    setRules(INITIAL_RULES);
  }, []);

  const handleAddIgnore = useCallback((word: string) => {
    const clean = word.trim();
    if (!clean) return;
    setSettings((prev) => {
      const exists = prev.ignorePatterns.some((p) => p.toLowerCase() === clean.toLowerCase());
      if (exists) return prev;
      return { ...prev, ignorePatterns: [...prev.ignorePatterns, clean] };
    });
  }, []);

  const handleRemoveIgnore = useCallback((word: string) => {
    setSettings((prev) => ({
      ...prev,
      ignorePatterns: prev.ignorePatterns.filter((p) => p.toLowerCase() !== word.toLowerCase()),
    }));
  }, []);

  const handleAiFailure = useCallback(
    (outcome: { error: string; code: string; retryAfterMs?: number; aborted?: boolean }) => {
      if (outcome.aborted) return;
      const isThrottle =
        outcome.code === "COOLDOWN" ||
        outcome.code === "TOKEN_BUCKET" ||
        outcome.code === "RATE_LIMIT_SHIELD" ||
        outcome.code === "UPSTREAM_RATE_LIMITED";

      setMetrics((prev) => ({
        ...prev,
        throttledCount: isThrottle ? prev.throttledCount + 1 : prev.throttledCount,
        aiCallsBlocked: !isThrottle ? prev.aiCallsBlocked + 1 : prev.aiCallsBlocked,
        lastError: outcome.error,
      }));
      setAiNotice({ type: isThrottle ? "cooldown" : "error", message: outcome.error });
      if (outcome.retryAfterMs) {
        setCooldownSecLeft(Math.ceil(outcome.retryAfterMs / 1000));
      }
    },
    []
  );

  const handleTriggerAiRewrite = useCallback(
    async (text: string, manual: boolean) => {
      if (settings.mode === "offline") return;
      setAiNotice(null);
      setAssistResult(null);
      setAiLoading(true);
      const outcome = await shieldRef.current.rewrite(text, settings.aiTone);
      setAiLoading(false);
      setCacheSize(shieldRef.current.getCacheSize());
      setMetrics((prev) => ({
        ...prev,
        tokensRemaining: shieldRef.current.getTokensRemaining(),
        cooldownUntil: shieldRef.current.getCooldownUntil(),
        circuitState: shieldRef.current.getCooldownUntil() ? "cooldown" : "closed",
      }));

      if (!outcome.ok) {
        handleAiFailure(outcome);
        return;
      }

      if (outcome.cacheHit) {
        setMetrics((prev) => ({ ...prev, aiCacheHits: prev.aiCacheHits + 1 }));
        if (manual) {
          setAiNotice({
            type: "cache",
            message: "Served instantly from the local LRU cache — zero API quota used.",
          });
        }
      } else {
        setMetrics((prev) => ({
          ...prev,
          aiCallsSent: prev.aiCallsSent + 1,
          lastModel: outcome.data.model ?? "gemini-helium",
        }));
      }

      setAiSuggestion({ response: outcome.data, sourceText: text });
    },
    [settings.mode, settings.aiTone, handleAiFailure]
  );

  const handleTriggerWriteAssist = useCallback(
    async (text: string, action: WriteAssistAction) => {
      if (settings.mode === "offline") return;
      setAiNotice(null);
      setAiSuggestion(null);
      setAiLoading(true);
      const outcome = await shieldRef.current.assist({
        text,
        action,
        style: settings.writeAssistStyle,
        glossary,
      });
      setAiLoading(false);
      setCacheSize(shieldRef.current.getCacheSize());
      setMetrics((prev) => ({
        ...prev,
        tokensRemaining: shieldRef.current.getTokensRemaining(),
        cooldownUntil: shieldRef.current.getCooldownUntil(),
        circuitState: shieldRef.current.getCooldownUntil() ? "cooldown" : "closed",
      }));

      if (!outcome.ok) {
        handleAiFailure(outcome);
        return;
      }

      if (outcome.cacheHit) {
        setMetrics((prev) => ({ ...prev, aiCacheHits: prev.aiCacheHits + 1 }));
        setAiNotice({
          type: "cache",
          message: "Served instantly from the local LRU cache — zero API quota used.",
        });
      } else {
        setMetrics((prev) => ({
          ...prev,
          aiCallsSent: prev.aiCallsSent + 1,
          lastModel: outcome.data.model ?? "gemini-helium",
        }));
      }

      setAssistResult(outcome.data);
    },
    [settings.mode, settings.writeAssistStyle, glossary, handleAiFailure]
  );

  const handleAcceptAiSuggestion = useCallback(
    (_correctedText: string, changes: AiRewriteChange[]) => {
      if (changes.length > 0) {
        setHistory((prev) =>
          [
            ...changes.slice(0, 6).map((c) => ({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              original: c.original,
              replacement: c.revised,
              kind: "ai" as const,
              source: `AI · ${c.reason}`,
              timestamp: Date.now(),
            })),
            ...prev,
          ].slice(0, 50)
        );
      }
      setAiSuggestion(null);
      setAiNotice(null);
    },
    []
  );

  const handleAcceptAssistResult = useCallback(
    (mode: "append" | "replace", text: string) => {
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          original: mode === "append" ? "Append" : "Replace",
          replacement: text.slice(0, 48) + (text.length > 48 ? "…" : ""),
          kind: "ai",
          source: `Write Assist · ${assistResult?.action ?? "draft"}`,
          timestamp: Date.now(),
        },
        ...prev.slice(0, 49),
      ]);
      setAssistResult(null);
      setAiNotice(null);
    },
    [assistResult]
  );

  const handleUndoHistoryItem = useCallback((ev: CorrectionEvent) => {
    setHistory((prev) => prev.filter((item) => item.id !== ev.id));
  }, []);

  const handleClearCache = useCallback(() => {
    shieldRef.current.clearCache();
    setCacheSize(0);
    showNotice("Cleared client LRU cache.");
  }, [showNotice]);

  const handleResetCircuit = useCallback(() => {
    shieldRef.current.resetCircuit();
    setCooldownSecLeft(0);
    setAiNotice(null);
    setMetrics((prev) => ({
      ...prev,
      tokensRemaining: shieldRef.current.getTokensRemaining(),
      circuitState: "closed",
      cooldownUntil: null,
    }));
    showNotice("Reset rate-limit shield and refilled tokens.");
  }, [showNotice]);

  const currentNavLabel =
    NAV_ITEMS.find((item) => item.id === activeNav)?.label ?? "Typing Sandbox";

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-14 flex items-center px-5 border-b border-slate-200 dark:border-slate-800">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap">
            EkaKey Studio
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? "bg-slate-900 text-white dark:bg-indigo-600 font-medium"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
            <span>Indexed words</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {trie.size()}
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
            <span>Macros / lore</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {snippets.length} / {glossary.length}
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
            <span>Global shortcut</span>
            <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              Ctrl+Alt+D
            </kbd>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] flex flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
            <div className="h-14 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
              <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-50">
                EkaKey Studio
              </span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg transition-colors cursor-pointer ${
                      active
                        ? "bg-slate-900 text-white dark:bg-indigo-600 font-medium"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 shrink-0 sticky top-0 z-30 flex items-center justify-between gap-4 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate whitespace-nowrap">
              <span>Workspace</span>
              <span className="mx-2 text-slate-300 dark:text-slate-700" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {currentNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = !settings.enabled;
                if (settings.soundCue) playCue("toggle");
                handleUpdateSettings({ enabled: next });
                showNotice(next ? "EkaKey enabled" : "EkaKey paused");
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                settings.enabled
                  ? "border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40"
                  : "border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700"
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {settings.enabled ? "Autocorrect On" : "Paused"}
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
            >
              {theme === "light" ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </button>
          </div>
        </header>

        {globalNotice && (
          <div className="fixed bottom-5 right-5 z-40 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium shadow-md animate-ekakey-pop">
            {globalNotice}
          </div>
        )}

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {activeNav === "sandbox" && (
            <TypingSandbox
              trie={trie}
              rules={rules}
              snippets={snippets}
              glossary={glossary}
              settings={settings}
              metrics={metrics}
              history={history}
              cooldownSecLeft={cooldownSecLeft}
              aiLoading={aiLoading}
              aiSuggestion={aiSuggestion}
              assistResult={assistResult}
              aiNotice={aiNotice}
              onUpdateSettings={handleUpdateSettings}
              onLocalCorrection={handleLocalCorrection}
              onSnippetExpanded={handleSnippetExpanded}
              onLearnRule={(typo, replacement) =>
                handleAddOrUpdateRule(typo, replacement, "learned")
              }
              onAddIgnore={handleAddIgnore}
              onTriggerAiRewrite={handleTriggerAiRewrite}
              onTriggerWriteAssist={handleTriggerWriteAssist}
              onAcceptAiSuggestion={handleAcceptAiSuggestion}
              onDismissAiSuggestion={() => setAiSuggestion(null)}
              onAcceptAssistResult={handleAcceptAssistResult}
              onDismissAssistResult={() => setAssistResult(null)}
              onUndoHistoryItem={handleUndoHistoryItem}
            />
          )}

          {activeNav === "snippets" && (
            <SnippetsView
              snippets={snippets}
              glossary={glossary}
              onSaveSnippet={handleSaveSnippet}
              onDeleteSnippet={handleDeleteSnippet}
              onResetSnippets={handleResetSnippets}
              onAddGlossary={handleAddGlossary}
              onDeleteGlossary={handleDeleteGlossary}
              onResetGlossary={handleResetGlossary}
            />
          )}

          {activeNav === "dictionary" && (
            <DictionaryView
              trie={trie}
              rules={rules}
              ignorePatterns={settings.ignorePatterns}
              onAddRule={handleAddOrUpdateRule}
              onDeleteRule={handleDeleteRule}
              onImportRules={handleImportRules}
              onResetRules={handleResetRules}
              onAddIgnore={handleAddIgnore}
              onRemoveIgnore={handleRemoveIgnore}
            />
          )}

          {activeNav === "shield" && (
            <ShieldView
              settings={settings}
              metrics={metrics}
              cacheSize={cacheSize}
              cooldownSecLeft={cooldownSecLeft}
              onUpdateSettings={handleUpdateSettings}
              onClearCache={handleClearCache}
              onResetCircuit={handleResetCircuit}
            />
          )}

          {activeNav === "export" && (
            <ExportExtensionView
              rules={rules}
              settings={settings}
              snippets={snippets}
            />
          )}

          {activeNav === "blueprint" && <BlueprintView />}
        </main>
      </div>
    </div>
  );
}
