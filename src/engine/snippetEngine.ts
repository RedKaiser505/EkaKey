import type { SnippetTemplate } from "../types/ekakey";

const BUILTIN_TOKENS = new Set(["date", "time", "year"]);

export function extractCustomPlaceholders(body: string): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const regex = /\{([a-zA-Z0-9_]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(body)) !== null) {
    const token = match[1];
    if (BUILTIN_TOKENS.has(token.toLowerCase())) continue;
    if (!seen.has(token)) {
      seen.add(token);
      ordered.push(token);
    }
  }
  return ordered;
}

export function applyBuiltins(text: string): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5);
  const yearStr = String(now.getFullYear());
  return text
    .replace(/\{date\}/gi, dateStr)
    .replace(/\{time\}/gi, timeStr)
    .replace(/\{year\}/gi, yearStr);
}

export function renderSnippet(body: string, values: Record<string, string>): string {
  let output = applyBuiltins(body);
  output = output.replace(/\{([a-zA-Z0-9_]+)\}/g, (full, key: string) => {
    const v = values[key];
    return typeof v === "string" && v.trim().length > 0 ? v : full;
  });
  return output;
}

export function extractCurrentTrigger(
  value: string,
  cursor: number
): { token: string; start: number } | null {
  const before = value.slice(0, cursor);
  const match = before.match(/(?:^|\s)([;/!][a-zA-Z0-9_-]{0,24})$/);
  if (!match) return null;
  const token = match[1];
  return {
    token,
    start: cursor - token.length,
  };
}

export function findExactSnippet(
  token: string,
  snippets: SnippetTemplate[]
): SnippetTemplate | null {
  const lower = token.toLowerCase();
  return snippets.find((s) => s.trigger.toLowerCase() === lower) ?? null;
}

export function getMatchingSnippets(
  token: string,
  snippets: SnippetTemplate[],
  limit = 4
): SnippetTemplate[] {
  const lower = token.toLowerCase();
  return snippets
    .filter((s) => s.trigger.toLowerCase().startsWith(lower))
    .sort((a, b) => b.count - a.count || a.trigger.localeCompare(b.trigger))
    .slice(0, limit);
}
