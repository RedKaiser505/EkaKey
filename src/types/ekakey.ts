export type EngineMode = "hybrid" | "offline" | "ai";

export type AiTone = "natural" | "concise" | "formal";

export type CorrectionSource = "learned" | "manual" | "core";

export type NavSection =
  | "sandbox"
  | "dictionary"
  | "shield"
  | "export"
  | "blueprint";

export interface CorrectionRule {
  typo: string;
  replacement: string;
  count: number;
  source: CorrectionSource;
  updatedAt: number;
}

export interface TrieCandidate {
  word: string;
  distance: number;
  frequency: number;
  source: "learned" | "manual" | "core" | "prefix";
  reason: string;
}

export interface CorrectionEvent {
  id: string;
  original: string;
  replacement: string;
  kind: "local" | "learned" | "ai" | "manual";
  source: string;
  timestamp: number;
}

export interface LastCorrectionSnapshot {
  originalTyped: string;
  appliedReplacement: string;
  wordEndIndex: number;
  timestamp: number;
}

export interface EngineSettings {
  enabled: boolean;
  mode: EngineMode;
  aiTone: AiTone;
  autoCorrectOnSpace: boolean;
  visualFx: boolean;
  soundCue: boolean;
  aiAutoDebounceMs: number;
  maxRequestsPerMinute: number;
  autoAiOnIdle: boolean;
  minWordsForAi: number;
  ignorePatterns: string[];
}

export interface ShieldMetrics {
  localHits: number;
  aiCacheHits: number;
  aiCallsSent: number;
  aiCallsBlocked: number;
  throttledCount: number;
  tokensRemaining: number;
  circuitState: "closed" | "cooldown";
  cooldownUntil: number | null;
  lastError: string | null;
  lastModel: string | null;
}

export interface AiRewriteChange {
  original: string;
  revised: string;
  reason: string;
}

export interface AiRewriteResponse {
  correctedText: string;
  changes: AiRewriteChange[];
  cached: boolean;
  serverTokensRemaining?: number;
  model?: string;
}

export interface EditorPreset {
  id: "email" | "chat" | "markdown" | "blank";
  label: string;
  hostLabel: string;
  placeholder: string;
  initialText: string;
}
