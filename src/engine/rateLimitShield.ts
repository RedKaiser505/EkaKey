import type {
  AiRewriteResponse,
  AiTone,
  GlossaryEntry,
  WriteAssistAction,
  WriteAssistResponse,
  WriteAssistStyle,
} from "../types/ekakey";

interface CachedEntry {
  data: AiRewriteResponse;
  expiresAt: number;
}

interface CachedAssistEntry {
  data: WriteAssistResponse;
  expiresAt: number;
}

const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;
const CLIENT_CACHE_MAX = 80;

export class ClientRateLimitShield {
  private cache = new Map<string, CachedEntry>();
  private assistCache = new Map<string, CachedAssistEntry>();
  private tokens: number;
  private maxRpm: number;
  private lastRefillAt: number = Date.now();
  private cooldownUntil: number | null = null;
  private inFlight: AbortController | null = null;

  constructor(maxRpm = 10) {
    this.maxRpm = Math.max(1, maxRpm);
    this.tokens = this.maxRpm;
  }

  setMaxRpm(maxRpm: number): void {
    this.maxRpm = Math.max(1, maxRpm);
    this.refill();
    this.tokens = Math.min(this.tokens, this.maxRpm);
  }

  private refill(): void {
    const now = Date.now();
    const elapsed = Math.max(0, now - this.lastRefillAt);
    const ratePerMs = this.maxRpm / 60000;
    this.tokens = Math.min(this.maxRpm, this.tokens + elapsed * ratePerMs);
    this.lastRefillAt = now;

    if (this.cooldownUntil && now >= this.cooldownUntil) {
      this.cooldownUntil = null;
    }
  }

  getTokensRemaining(): number {
    this.refill();
    return Math.floor(this.tokens);
  }

  getCooldownUntil(): number | null {
    this.refill();
    return this.cooldownUntil;
  }

  getCacheSize(): number {
    return this.cache.size + this.assistCache.size;
  }

  clearCache(): void {
    this.cache.clear();
    this.assistCache.clear();
  }

  resetCircuit(): void {
    this.cooldownUntil = null;
    this.tokens = this.maxRpm;
    this.lastRefillAt = Date.now();
  }

  cancelPending(): void {
    if (this.inFlight) {
      this.inFlight.abort();
      this.inFlight = null;
    }
  }

  private keyFor(text: string, tone: AiTone): string {
    return `${tone}::${text.trim().replace(/\s+/g, " ")}`;
  }

  lookupCache(text: string, tone: AiTone): AiRewriteResponse | null {
    const key = this.keyFor(text, tone);
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return null;
    }
    this.cache.delete(key);
    this.cache.set(key, entry);
    return { ...entry.data, cached: true };
  }

  private saveCache(text: string, tone: AiTone, data: AiRewriteResponse): void {
    const key = this.keyFor(text, tone);
    this.cache.set(key, {
      data,
      expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
    });
    while (this.cache.size > CLIENT_CACHE_MAX) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  async rewrite(
    text: string,
    tone: AiTone
  ): Promise<
    | { ok: true; data: AiRewriteResponse; cacheHit: boolean }
    | { ok: false; error: string; code: string; retryAfterMs?: number; aborted?: boolean }
  > {
    const trimmed = text.trim();
    if (!trimmed) {
      return { ok: false, error: "Nothing to check yet.", code: "EMPTY" };
    }

    const cached = this.lookupCache(trimmed, tone);
    if (cached) {
      return { ok: true, data: cached, cacheHit: true };
    }

    this.refill();
    const now = Date.now();
    if (this.cooldownUntil && now < this.cooldownUntil) {
      const waitSec = Math.ceil((this.cooldownUntil - now) / 1000);
      return {
        ok: false,
        error: `Cooldown active for ${waitSec}s to prevent rate limiting. Local autoTrie remains active.`,
        code: "COOLDOWN",
        retryAfterMs: this.cooldownUntil - now,
      };
    }

    if (this.tokens < 1) {
      const needed = 1 - this.tokens;
      const waitMs = Math.ceil(needed / (this.maxRpm / 60000));
      return {
        ok: false,
        error: `Client token bucket paused AI requests for ${Math.ceil(waitMs / 1000)}s. Local autoTrie stays active.`,
        code: "TOKEN_BUCKET",
        retryAfterMs: waitMs,
      };
    }

    this.cancelPending();
    const controller = new AbortController();
    this.inFlight = controller;
    this.tokens = Math.max(0, this.tokens - 1);

    try {
      const res = await fetch("/api/rewrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, tone }),
        signal: controller.signal,
      });

      const payload = (await res.json().catch(() => ({}))) as Partial<AiRewriteResponse> & {
        error?: string;
        code?: string;
        retryAfterMs?: number;
      };

      if (!res.ok) {
        if (res.status === 429) {
          const retryMs = typeof payload.retryAfterMs === "number" ? payload.retryAfterMs : 20000;
          this.cooldownUntil = Date.now() + retryMs;
          return {
            ok: false,
            error: payload.error || "Rate limited. Switched to offline Trie cooldown.",
            code: payload.code || "RATE_LIMITED",
            retryAfterMs: retryMs,
          };
        }
        return {
          ok: false,
          error: payload.error || "AI rewrite request failed.",
          code: payload.code || "HTTP_ERROR",
        };
      }

      const data: AiRewriteResponse = {
        correctedText: typeof payload.correctedText === "string" ? payload.correctedText : trimmed,
        changes: Array.isArray(payload.changes) ? payload.changes : [],
        cached: Boolean(payload.cached),
        serverTokensRemaining: payload.serverTokensRemaining,
        model: payload.model,
      };

      this.saveCache(trimmed, tone, data);
      return { ok: true, data, cacheHit: Boolean(payload.cached) };
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return { ok: false, error: "Request cancelled.", code: "ABORTED", aborted: true };
      }
      return {
        ok: false,
        error: "Could not reach the rewrite server. Local autoTrie remains active.",
        code: "NETWORK_ERROR",
      };
    } finally {
      if (this.inFlight === controller) {
        this.inFlight = null;
      }
    }
  }

  async assist(params: {
    text: string;
    action: WriteAssistAction;
    style: WriteAssistStyle;
    glossary: GlossaryEntry[];
  }): Promise<
    | { ok: true; data: WriteAssistResponse; cacheHit: boolean }
    | { ok: false; error: string; code: string; retryAfterMs?: number; aborted?: boolean }
  > {
    const trimmed = params.text.trim();
    if (!trimmed) {
      return { ok: false, error: "Write a line or paragraph first.", code: "EMPTY" };
    }

    const glossaryKey = params.glossary.map((g) => `${g.term}:${g.category}`).join("|");
    const cacheKey = `${params.action}::${params.style}::${glossaryKey}::${trimmed.replace(/\s+/g, " ")}`;
    const entry = this.assistCache.get(cacheKey);
    if (entry && entry.expiresAt > Date.now()) {
      return { ok: true, data: { ...entry.data, cached: true }, cacheHit: true };
    }

    this.refill();
    const now = Date.now();
    if (this.cooldownUntil && now < this.cooldownUntil) {
      const waitSec = Math.ceil((this.cooldownUntil - now) / 1000);
      return {
        ok: false,
        error: `Cooldown active for ${waitSec}s to prevent rate limiting. Local snippets and autoTrie stay active.`,
        code: "COOLDOWN",
        retryAfterMs: this.cooldownUntil - now,
      };
    }

    if (this.tokens < 1) {
      const needed = 1 - this.tokens;
      const waitMs = Math.ceil(needed / (this.maxRpm / 60000));
      return {
        ok: false,
        error: `Client token bucket paused AI requests for ${Math.ceil(waitMs / 1000)}s.`,
        code: "TOKEN_BUCKET",
        retryAfterMs: waitMs,
      };
    }

    this.cancelPending();
    const controller = new AbortController();
    this.inFlight = controller;
    this.tokens = Math.max(0, this.tokens - 1);

    try {
      const res = await fetch("/api/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          action: params.action,
          style: params.style,
          glossary: params.glossary.slice(0, 15).map((g) => ({
            term: g.term,
            category: g.category,
            note: g.note,
          })),
        }),
        signal: controller.signal,
      });

      const payload = (await res.json().catch(() => ({}))) as Partial<WriteAssistResponse> & {
        error?: string;
        code?: string;
        retryAfterMs?: number;
      };

      if (!res.ok) {
        if (res.status === 429) {
          const retryMs = typeof payload.retryAfterMs === "number" ? payload.retryAfterMs : 20000;
          this.cooldownUntil = Date.now() + retryMs;
          return {
            ok: false,
            error: payload.error || "Rate limited. Switched to offline cooldown.",
            code: payload.code || "RATE_LIMITED",
            retryAfterMs: retryMs,
          };
        }
        return {
          ok: false,
          error: payload.error || "Write Assist request failed.",
          code: payload.code || "HTTP_ERROR",
        };
      }

      const data: WriteAssistResponse = {
        text: typeof payload.text === "string" ? payload.text : "",
        notes: Array.isArray(payload.notes) ? payload.notes : [],
        cached: Boolean(payload.cached),
        action: params.action,
        serverTokensRemaining: payload.serverTokensRemaining,
        model: payload.model,
      };

      this.assistCache.set(cacheKey, {
        data,
        expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
      });
      while (this.assistCache.size > CLIENT_CACHE_MAX) {
        const oldest = this.assistCache.keys().next().value;
        if (oldest === undefined) break;
        this.assistCache.delete(oldest);
      }

      return { ok: true, data, cacheHit: Boolean(payload.cached) };
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return { ok: false, error: "Request cancelled.", code: "ABORTED", aborted: true };
      }
      return {
        ok: false,
        error: "Could not reach the Write Assist server. Local tools remain active.",
        code: "NETWORK_ERROR",
      };
    } finally {
      if (this.inFlight === controller) {
        this.inFlight = null;
      }
    }
  }
}
