import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === "production";

interface RewriteChange {
  original: string;
  revised: string;
  reason: string;
}

interface RewriteResult {
  correctedText: string;
  changes: RewriteChange[];
}

interface CacheEntry {
  result: RewriteResult;
  expiresAt: number;
}

interface AssistResult {
  text: string;
  notes: string[];
}

interface AssistCacheEntry {
  result: AssistResult;
  expiresAt: number;
}

interface BucketState {
  tokens: number;
  lastRefillAt: number;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const SERVER_MAX_RPM = 12;
const REFILL_RATE_PER_MS = SERVER_MAX_RPM / 60000;

const responseCache = new Map<string, CacheEntry>();
const assistCache = new Map<string, AssistCacheEntry>();
const rateBuckets = new Map<string, BucketState>();

function pruneCache(): void {
  const now = Date.now();
  for (const [key, entry] of responseCache.entries()) {
    if (entry.expiresAt <= now) {
      responseCache.delete(key);
    }
  }
  while (responseCache.size > CACHE_MAX_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey === undefined) break;
    responseCache.delete(oldestKey);
  }
}

function pruneAssistCache(): void {
  const now = Date.now();
  for (const [key, entry] of assistCache.entries()) {
    if (entry.expiresAt <= now) {
      assistCache.delete(key);
    }
  }
  while (assistCache.size > CACHE_MAX_ENTRIES) {
    const oldestKey = assistCache.keys().next().value;
    if (oldestKey === undefined) break;
    assistCache.delete(oldestKey);
  }
}

function consumeToken(clientKey: string): { allowed: boolean; retryAfterMs: number; remaining: number } {
  const now = Date.now();
  const existing = rateBuckets.get(clientKey);
  if (!existing) {
    rateBuckets.set(clientKey, { tokens: SERVER_MAX_RPM - 1, lastRefillAt: now });
    return { allowed: true, retryAfterMs: 0, remaining: SERVER_MAX_RPM - 1 };
  }
  const elapsed = now - existing.lastRefillAt;
  const refilled = Math.min(SERVER_MAX_RPM, existing.tokens + elapsed * REFILL_RATE_PER_MS);
  existing.lastRefillAt = now;

  if (refilled >= 1) {
    existing.tokens = refilled - 1;
    return { allowed: true, retryAfterMs: 0, remaining: Math.floor(existing.tokens) };
  }

  existing.tokens = refilled;
  const needed = 1 - refilled;
  const retryAfterMs = Math.ceil(needed / REFILL_RATE_PER_MS);
  return { allowed: false, retryAfterMs, remaining: 0 };
}

function normalizeCacheKey(text: string, tone: string): string {
  return `${tone}::${text.trim().replace(/\s+/g, " ")}`;
}

function createAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

const ai = createAiClient();

async function startServer(): Promise<void> {
  const app = express();
  app.set("trust proxy", true);
  app.use(express.json({ limit: "32kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      aiConfigured: ai !== null,
      cacheSize: responseCache.size,
      serverMaxRpm: SERVER_MAX_RPM,
      model: "gemini-helium",
    });
  });

  app.post("/api/rewrite", async (req, res) => {
    const rawText = typeof req.body?.text === "string" ? req.body.text : "";
    const tone =
      req.body?.tone === "concise" || req.body?.tone === "formal" || req.body?.tone === "natural"
        ? (req.body.tone as "natural" | "concise" | "formal")
        : "natural";

    const trimmed = rawText.trim();
    if (!trimmed) {
      res.status(400).json({ error: "Please provide text to check.", code: "INVALID_INPUT" });
      return;
    }
    if (trimmed.length > 1500) {
      res.status(400).json({
        error: "Keep AI rewrite requests under 1,500 characters to avoid quota spikes.",
        code: "TEXT_TOO_LONG",
      });
      return;
    }

    const cacheKey = normalizeCacheKey(trimmed, tone);
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({
        ...cached.result,
        cached: true,
        serverTokensRemaining: rateBuckets.get(req.ip || "local")?.tokens ?? SERVER_MAX_RPM,
        model: "gemini-helium",
      });
      return;
    }

    const clientKey = req.ip || "local";
    const bucket = consumeToken(clientKey);
    if (!bucket.allowed) {
      res.setHeader("Retry-After", String(Math.ceil(bucket.retryAfterMs / 1000)));
      res.status(429).json({
        error: `Local rate shield paused AI requests for ${Math.ceil(bucket.retryAfterMs / 1000)}s. Offline Trie autocorrect stays active.`,
        code: "RATE_LIMIT_SHIELD",
        retryAfterMs: bucket.retryAfterMs,
        serverTokensRemaining: 0,
      });
      return;
    }

    if (!ai) {
      res.status(503).json({
        error: "GEMINI_API_KEY is not configured in Settings > Secrets. Switch to Offline Trie or configure your key to enable AI rewrites.",
        code: "KEY_MISSING",
        serverTokensRemaining: bucket.remaining,
      });
      return;
    }

    const toneInstructions =
      tone === "concise"
        ? "Fix spelling, grammar, and punctuation, and tighten wordy phrasing slightly without dropping meaning."
        : tone === "formal"
          ? "Fix spelling, grammar, and punctuation, and adjust phrasing to a clear, polite professional tone."
          : "Fix spelling, grammar, punctuation, and contextual homophones (their/there, its/it's, affect/effect) while preserving the writer's natural voice and formatting.";

    try {
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: `You are an ultra-concise desktop autocorrect assistant. ${toneInstructions} Do not invent facts or add commentary. Return JSON matching the schema. If the text is already clean, return it unchanged with an empty changes array.`,
        input: trimmed,
        store: false,
        generation_config: {
          thinking_level: "minimal",
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              correctedText: {
                type: "string",
                description: "The corrected text.",
              },
              changes: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    original: { type: "string" },
                    revised: { type: "string" },
                    reason: { type: "string" },
                  },
                  required: ["original", "revised", "reason"],
                },
                description: "Specific edits made, empty if unchanged.",
              },
            },
            required: ["correctedText", "changes"],
          },
        },
      });

      const rawOutput = interaction.output_text?.trim() || "";
      let parsed: RewriteResult;
      try {
        const candidate = JSON.parse(rawOutput) as Partial<RewriteResult>;
        parsed = {
          correctedText: typeof candidate.correctedText === "string" ? candidate.correctedText : trimmed,
          changes: Array.isArray(candidate.changes)
            ? candidate.changes
                .filter(
                  (c): c is RewriteChange =>
                    typeof c?.original === "string" &&
                    typeof c?.revised === "string" &&
                    typeof c?.reason === "string"
                )
                .slice(0, 20)
            : [],
        };
      } catch {
        res.status(502).json({
          error: "AI returned an unexpected format. Offline Trie autocorrect remains active.",
          code: "INVALID_RESPONSE",
          serverTokensRemaining: bucket.remaining,
        });
        return;
      }

      pruneCache();
      responseCache.set(cacheKey, {
        result: parsed,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });

      res.json({
        ...parsed,
        cached: false,
        serverTokensRemaining: bucket.remaining,
        model: "gemini-helium",
      });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string; code?: string };
      const status = typeof errorObj?.status === "number" ? errorObj.status : 500;
      const message = typeof errorObj?.message === "string" ? errorObj.message : "AI rewrite request failed.";

      if (status === 429 || message.includes("RESOURCE_EXHAUSTED")) {
        res.status(429).json({
          error: "Upstream Gemini quota reached. The rate shield opened a temporary cooldown while Offline Trie keeps running.",
          code: "UPSTREAM_RATE_LIMITED",
          retryAfterMs: 30000,
          serverTokensRemaining: bucket.remaining,
        });
        return;
      }

      if (status === 403 || status === 400 || message.includes("API_KEY_INVALID")) {
        res.status(status).json({
          error: "Unable to authenticate with Gemini API. Check GEMINI_API_KEY in Settings > Secrets.",
          code: "AUTH_ERROR",
          serverTokensRemaining: bucket.remaining,
        });
        return;
      }

      res.status(status >= 400 && status < 600 ? status : 502).json({
        error: "AI rewrite request could not be completed. Offline Trie stays active.",
        code: "UPSTREAM_ERROR",
        serverTokensRemaining: bucket.remaining,
      });
    }
  });

  app.post("/api/assist", async (req, res) => {
    const rawText = typeof req.body?.text === "string" ? req.body.text : "";
    const action =
      req.body?.action === "continue" ||
      req.body?.action === "expand" ||
      req.body?.action === "dialogue" ||
      req.body?.action === "sensory" ||
      req.body?.action === "polish"
        ? (req.body.action as "continue" | "expand" | "dialogue" | "sensory" | "polish")
        : "continue";
    const style =
      req.body?.style === "xianxia" ||
      req.body?.style === "wuxia" ||
      req.body?.style === "fantasy" ||
      req.body?.style === "urban"
        ? (req.body.style as "xianxia" | "wuxia" | "fantasy" | "urban")
        : "xianxia";
    const rawGlossary: unknown[] = Array.isArray(req.body?.glossary) ? req.body.glossary : [];
    const glossary: Array<{ term: string; category: string; note: string }> = [];
    for (const entry of rawGlossary) {
      if (glossary.length >= 15) break;
      if (
        entry &&
        typeof entry === "object" &&
        typeof (entry as { term?: unknown }).term === "string" &&
        typeof (entry as { note?: unknown }).note === "string"
      ) {
        const g = entry as { term: string; category?: unknown; note: string };
        glossary.push({
          term: g.term.slice(0, 60),
          category: typeof g.category === "string" ? g.category.slice(0, 20) : "term",
          note: g.note.slice(0, 120),
        });
      }
    }

    const trimmed = rawText.trim();
    if (!trimmed) {
      res.status(400).json({ error: "Write or paste a paragraph before running Write Assist.", code: "INVALID_INPUT" });
      return;
    }
    if (trimmed.length > 2400) {
      res.status(400).json({
        error: "Keep Write Assist excerpts under 2,400 characters to protect quota.",
        code: "TEXT_TOO_LONG",
      });
      return;
    }

    const glossaryKey = glossary.map((g) => `${g.term}:${g.category}`).join("|");
    const cacheKey = `assist::${action}::${style}::${glossaryKey}::${trimmed.replace(/\s+/g, " ")}`;
    const cachedAssist = assistCache.get(cacheKey);
    if (cachedAssist && cachedAssist.expiresAt > Date.now()) {
      res.json({
        ...cachedAssist.result,
        action,
        cached: true,
        serverTokensRemaining: rateBuckets.get(req.ip || "local")?.tokens ?? SERVER_MAX_RPM,
        model: "gemini-helium",
      });
      return;
    }

    const clientKey = req.ip || "local";
    const bucket = consumeToken(clientKey);
    if (!bucket.allowed) {
      res.setHeader("Retry-After", String(Math.ceil(bucket.retryAfterMs / 1000)));
      res.status(429).json({
        error: `Local rate shield paused AI requests for ${Math.ceil(bucket.retryAfterMs / 1000)}s. Snippet expansion and Trie autocorrect stay active.`,
        code: "RATE_LIMIT_SHIELD",
        retryAfterMs: bucket.retryAfterMs,
        serverTokensRemaining: 0,
      });
      return;
    }

    if (!ai) {
      res.status(503).json({
        error: "GEMINI_API_KEY is not configured in Settings > Secrets. Add your key to enable AI Write Assist.",
        code: "KEY_MISSING",
        serverTokensRemaining: bucket.remaining,
      });
      return;
    }

    const styleDesc =
      style === "xianxia"
        ? "English-translated Xianxia / cultivation webnovel (crisp pacing, qi/realm atmosphere, restraint over purple prose)"
        : style === "wuxia"
          ? "classic Wuxia martial-arts webnovel (tactile bladework, sect honor, brisk kinetic verbs)"
          : style === "urban"
            ? "modern urban webnovel (sharp dialogue, punchy short paragraphs, relatable tension)"
            : "webnovel fantasy (vivid pacing, clear blocking, strong chapter-hook momentum)";

    const actionInstruction =
      action === "continue"
        ? "Write the next 1–2 short paragraphs continuing seamlessly from the exact end of the excerpt. Match tense, POV, and voice. Do NOT repeat the user's text."
        : action === "expand"
          ? "Rewrite and expand the excerpt into richer scene beats (roughly 1.5x length) with clearer pacing, physical action, and stakes. Preserve all plot facts and names."
          : action === "dialogue"
            ? "Sharpen or add natural, tense dialogue with expressive action tags and subtext suited for webnovel readers. Keep existing names and facts."
            : action === "sensory"
              ? "Layer subtle sensory details (light, sound, temperature, posture) into the excerpt to heighten atmosphere without bloating sentences."
              : "Tighten prose rhythm, eliminate clunky repetition, and polish readability for fast webnovel scrolling while keeping every fact intact.";

    const glossaryContext =
      glossary.length > 0
        ? `\nCanonical Lore Glossary (use exact spellings and stay consistent):\n${glossary
            .map((g) => `- ${g.term} (${g.category}): ${g.note}`)
            .join("\n")}`
        : "";

    try {
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: `You are a focused ${styleDesc} writing assistant. ${actionInstruction} Return strict JSON with "text" and up to 3 brief "notes" (e.g., continuity or pacing tips).${glossaryContext}`,
        input: trimmed,
        store: false,
        generation_config: {
          thinking_level: "minimal",
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              text: { type: "string", description: "Generated continuation or revised excerpt." },
              notes: {
                type: "array",
                items: { type: "string" },
                description: "Up to 3 short editorial or continuity notes.",
              },
            },
            required: ["text", "notes"],
          },
        },
      });

      const rawOutput = interaction.output_text?.trim() || "";
      let parsed: AssistResult;
      try {
        const candidate = JSON.parse(rawOutput) as Partial<AssistResult>;
        parsed = {
          text: typeof candidate.text === "string" ? candidate.text : "",
          notes: Array.isArray(candidate.notes)
            ? candidate.notes.filter((n): n is string => typeof n === "string").slice(0, 3)
            : [],
        };
      } catch {
        res.status(502).json({
          error: "AI returned an unexpected format. Try again or switch to Offline Trie.",
          code: "INVALID_RESPONSE",
          serverTokensRemaining: bucket.remaining,
        });
        return;
      }

      pruneAssistCache();
      assistCache.set(cacheKey, {
        result: parsed,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });

      res.json({
        ...parsed,
        action,
        cached: false,
        serverTokensRemaining: bucket.remaining,
        model: "gemini-helium",
      });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === "number" ? errorObj.status : 500;
      const message = typeof errorObj?.message === "string" ? errorObj.message : "Write Assist request failed.";

      if (status === 429 || message.includes("RESOURCE_EXHAUSTED")) {
        res.status(429).json({
          error: "Upstream Gemini quota reached. Cooldown opened while local snippets and Trie stay active.",
          code: "UPSTREAM_RATE_LIMITED",
          retryAfterMs: 30000,
          serverTokensRemaining: bucket.remaining,
        });
        return;
      }

      if (status === 403 || status === 400 || message.includes("API_KEY_INVALID")) {
        res.status(status).json({
          error: "Unable to authenticate with Gemini API. Check GEMINI_API_KEY in Settings > Secrets.",
          code: "AUTH_ERROR",
          serverTokensRemaining: bucket.remaining,
        });
        return;
      }

      res.status(status >= 400 && status < 600 ? status : 502).json({
        error: "Write Assist request could not be completed. Local tools stay active.",
        code: "UPSTREAM_ERROR",
        serverTokensRemaining: bucket.remaining,
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`EkaKey Studio server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
