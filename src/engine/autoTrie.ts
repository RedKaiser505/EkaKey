import type { CorrectionRule, TrieCandidate } from "../types/ekakey";

interface TrieNode {
  children: Map<string, TrieNode>;
  isWord: boolean;
  frequency: number;
  word: string;
}

function createNode(): TrieNode {
  return {
    children: new Map(),
    isWord: false,
    frequency: 0,
    word: "",
  };
}

export function matchCase(template: string, replacement: string): string {
  if (!template || !replacement) return replacement;
  if (template.length > 1 && template === template.toUpperCase()) {
    return replacement.toUpperCase();
  }
  if (template[0] === template[0].toUpperCase() && template.slice(1) === template.slice(1).toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

export function damerauLevenshtein(a: string, b: string, maxDistance = 2): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDistance) return maxDistance + 1;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: lenA + 1 }, () => new Array(lenB + 1).fill(0));

  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    let rowMin = maxDistance + 1;
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDistance) return maxDistance + 1;
  }

  return dp[lenA][lenB];
}

export class AutoTrie {
  private root: TrieNode = createNode();
  private vocab: Map<string, number> = new Map();
  private lengthBuckets: Map<number, string[]> = new Map();

  insert(word: string, frequency = 10): void {
    const clean = word.trim().toLowerCase();
    if (!clean) return;
    let node = this.root;
    for (const ch of clean) {
      let next = node.children.get(ch);
      if (!next) {
        next = createNode();
        node.children.set(ch, next);
      }
      node = next;
    }
    const existingFreq = this.vocab.get(clean);
    if (existingFreq === undefined) {
      const bucket = this.lengthBuckets.get(clean.length) || [];
      bucket.push(clean);
      this.lengthBuckets.set(clean.length, bucket);
    }
    const nextFreq = Math.max(existingFreq ?? 0, frequency);
    node.isWord = true;
    node.frequency = nextFreq;
    node.word = clean;
    this.vocab.set(clean, nextFreq);
  }

  hasWord(word: string): boolean {
    const clean = word.trim().toLowerCase();
    if (!clean) return false;
    return this.vocab.has(clean);
  }

  size(): number {
    return this.vocab.size;
  }

  getPrefixSuggestions(prefix: string, limit = 5): TrieCandidate[] {
    const clean = prefix.trim().toLowerCase();
    if (!clean) return [];
    let node = this.root;
    for (const ch of clean) {
      const next = node.children.get(ch);
      if (!next) return [];
      node = next;
    }

    const collected: Array<{ word: string; frequency: number }> = [];
    const stack: TrieNode[] = [node];
    while (stack.length > 0 && collected.length < 40) {
      const curr = stack.pop()!;
      if (curr.isWord && curr.word !== clean) {
        collected.push({ word: curr.word, frequency: curr.frequency });
      }
      for (const child of curr.children.values()) {
        stack.push(child);
      }
    }

    collected.sort((a, b) => b.frequency - a.frequency || a.word.length - b.word.length);
    return collected.slice(0, limit).map((item) => ({
      word: matchCase(prefix, item.word),
      distance: Math.max(0, item.word.length - clean.length),
      frequency: item.frequency,
      source: "prefix",
      reason: "Prefix completion",
    }));
  }

  findBestCorrection(
    rawWord: string,
    rulesMap: Map<string, CorrectionRule>,
    ignoreSet: Set<string>
  ): { replacement: string; source: "learned" | "manual" | "core" | "fuzzy"; distance: number } | null {
    const lower = rawWord.toLowerCase();
    if (lower.length < 2) return null;
    if (ignoreSet.has(lower)) return null;
    if (/^\d+$/.test(lower)) return null;
    if (rawWord.includes("/") || rawWord.includes("@") || rawWord.includes("_")) return null;

    // 1. User learned / manual / core explicit rule takes highest priority
    const directRule = rulesMap.get(lower);
    if (directRule && directRule.replacement.toLowerCase() !== lower) {
      return {
        replacement: directRule.source === "manual" && directRule.replacement.includes(" ")
          ? directRule.replacement
          : matchCase(rawWord, directRule.replacement),
        source: directRule.source,
        distance: damerauLevenshtein(lower, directRule.replacement.toLowerCase(), 3),
      };
    }

    // 2. Skip if already a known valid vocabulary word
    if (this.hasWord(lower)) {
      return null;
    }

    // 3. Fuzzy Damerau-Levenshtein lookup across nearby length buckets
    const maxDist = lower.length <= 4 ? 1 : 2;
    let bestWord = "";
    let bestDist = maxDist + 1;
    let bestFreq = -1;

    for (let len = Math.max(2, lower.length - maxDist); len <= lower.length + maxDist; len++) {
      const bucket = this.lengthBuckets.get(len);
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const candidate = bucket[i];
        const dist = damerauLevenshtein(lower, candidate, maxDist);
        if (dist <= maxDist) {
          const freq = this.vocab.get(candidate) ?? 0;
          if (dist < bestDist || (dist === bestDist && freq > bestFreq)) {
            bestDist = dist;
            bestFreq = freq;
            bestWord = candidate;
          }
        }
      }
    }

    if (bestWord && bestDist <= maxDist) {
      return {
        replacement: matchCase(rawWord, bestWord),
        source: "fuzzy",
        distance: bestDist,
      };
    }

    return null;
  }

  getHudCandidates(
    rawWord: string,
    rulesMap: Map<string, CorrectionRule>,
    ignoreSet: Set<string>,
    limit = 4
  ): TrieCandidate[] {
    const lower = rawWord.toLowerCase();
    if (!lower) return [];
    const results: TrieCandidate[] = [];
    const seen = new Set<string>();

    const add = (candidate: TrieCandidate) => {
      const key = candidate.word.toLowerCase();
      if (seen.has(key) || key === lower) return;
      seen.add(key);
      results.push(candidate);
    };

    const directRule = rulesMap.get(lower);
    if (directRule && !ignoreSet.has(lower)) {
      add({
        word: directRule.source === "manual" && directRule.replacement.includes(" ")
          ? directRule.replacement
          : matchCase(rawWord, directRule.replacement),
        distance: damerauLevenshtein(lower, directRule.replacement.toLowerCase(), 3),
        frequency: directRule.count * 100,
        source: directRule.source,
        reason:
          directRule.source === "learned"
            ? `Learned (${directRule.count}×)`
            : directRule.source === "manual"
              ? "Custom rule"
              : "Known typo",
      });
    }

    if (lower.length >= 2 && !this.hasWord(lower) && !ignoreSet.has(lower)) {
      const maxDist = lower.length <= 4 ? 1 : 2;
      const fuzzy: Array<{ word: string; dist: number; freq: number }> = [];
      for (let len = Math.max(2, lower.length - maxDist); len <= lower.length + maxDist; len++) {
        const bucket = this.lengthBuckets.get(len);
        if (!bucket) continue;
        for (const candidate of bucket) {
          const dist = damerauLevenshtein(lower, candidate, maxDist);
          if (dist <= maxDist) {
            fuzzy.push({ word: candidate, dist, freq: this.vocab.get(candidate) ?? 0 });
          }
        }
      }
      fuzzy.sort((a, b) => a.dist - b.dist || b.freq - a.freq);
      for (const item of fuzzy.slice(0, 3)) {
        add({
          word: matchCase(rawWord, item.word),
          distance: item.dist,
          frequency: item.freq,
          source: "core",
          reason: `Edit dist ${item.dist}`,
        });
      }
    }

    const prefixMatches = this.getPrefixSuggestions(rawWord, limit);
    for (const item of prefixMatches) {
      add(item);
    }

    return results.slice(0, limit);
  }
}

export function buildAutoTrie(
  coreWords: Array<[string, number]>,
  rules: CorrectionRule[]
): AutoTrie {
  const trie = new AutoTrie();
  for (const [word, freq] of coreWords) {
    trie.insert(word, freq);
  }
  for (const rule of rules) {
    if (!rule.replacement.includes(" ")) {
      trie.insert(rule.replacement, 300 + rule.count * 25);
    }
  }
  return trie;
}
