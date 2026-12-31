import type { GlossaryEntry, SnippetTemplate } from "../types/ekakey";

const now = Date.now();

export const INITIAL_SNIPPETS: SnippetTemplate[] = [
  {
    id: "snip-stat",
    trigger: ";stat",
    title: "System Status Window",
    category: "macro",
    count: 6,
    updatedAt: now - 3600 * 1000 * 5,
    body: `[Name: {name}]
[Cultivation: {realm}]
[Active Art: {skill}]
[Condition: Steady]`,
  },
  {
    id: "snip-ch",
    trigger: ";ch",
    title: "Chapter Header",
    category: "macro",
    count: 9,
    updatedAt: now - 3600 * 1000 * 12,
    body: `Chapter {number}: {title}
---
Drafted {date}
`,
  },
  {
    id: "snip-break",
    trigger: ";break",
    title: "Breakthrough Scene Beat",
    category: "scene",
    count: 3,
    updatedAt: now - 3600 * 1000 * 18,
    body: `{name} inhaled sharply as the ambient qi coiled inward. A hairline crack echoed through the {realm} bottleneck, and for a heartbeat the courtyard fell utterly silent.`,
  },
  {
    id: "snip-duel",
    trigger: ";duel",
    title: "Combat Exchange Beat",
    category: "scene",
    count: 4,
    updatedAt: now - 3600 * 1000 * 22,
    body: `Steel rang against qi barrier as {attacker} closed the gap in a single breath. {defender} tilted half a step sideways, answering the lunge with a crisp flick of the wrist.`,
  },
  {
    id: "snip-dlg",
    trigger: ";dlg",
    title: "Tense Dialogue Tag",
    category: "dialogue",
    count: 5,
    updatedAt: now - 3600 * 1000 * 10,
    body: `"{line}" {speaker} said, eyes narrowing over the rim of the teacup.`,
  },
  {
    id: "snip-lore",
    trigger: ";lore",
    title: "Sect & Origin Card",
    category: "glossary",
    count: 2,
    updatedAt: now - 3600 * 1000 * 30,
    body: `({sect} — {note})`,
  },
];

export const INITIAL_GLOSSARY: GlossaryEntry[] = [
  {
    id: "gl-1",
    term: "Lin Chen",
    category: "character",
    note: "Protagonist; calm, observant inner-court disciple favoring palm techniques.",
  },
  {
    id: "gl-2",
    term: "Azure Cloud Sect",
    category: "sect",
    note: "Orthodox mountain sect known for sword intent and misty stone terraces.",
  },
  {
    id: "gl-3",
    term: "Foundation Establishment",
    category: "realm",
    note: "Second major realm after Qi Condensation; stabilizes spiritual sea.",
  },
  {
    id: "gl-4",
    term: "Jade Spirit Pill",
    category: "item",
    note: "Pale green medicinal pill that clears meridian impurities during breakthrough.",
  },
];
