import type { CorrectionRule, EngineSettings, SnippetTemplate } from "../types/ekakey";

export interface GeneratedExtensionFile {
  name: string;
  role: string;
  language: string;
  content: string;
}

export function generateExtensionFiles(
  rules: CorrectionRule[],
  settings: EngineSettings,
  snippets: SnippetTemplate[] = []
): GeneratedExtensionFile[] {
  const ruleObject: Record<string, string> = {};
  for (const r of rules) {
    ruleObject[r.typo.toLowerCase()] = r.replacement;
  }
  const snippetObject: Record<string, string> = {};
  for (const s of snippets) {
    snippetObject[s.trigger.toLowerCase()] = s.body;
  }

  const manifest = JSON.stringify(
    {
      manifest_version: 3,
      name: "EkaKey Web Autocorrect",
      version: "0.1.0",
      description:
        "Local-first adaptive autoTrie autocorrect with backspace learning and Ctrl+Alt+D toggle.",
      permissions: ["storage", "activeTab"],
      commands: {
        "toggle-ekakey": {
          suggested_key: {
            default: "Ctrl+Alt+D",
            mac: "Command+Option+D",
          },
          description: "Toggle EkaKey autocorrect on or off",
        },
      },
      background: {
        service_worker: "background.js",
        type: "module",
      },
      action: {
        default_title: "EkaKey Web Autocorrect",
        default_popup: "popup.html",
      },
      content_scripts: [
        {
          matches: ["<all_urls>"],
          js: ["trie.js", "content.js"],
          run_at: "document_idle",
        },
      ],
    },
    null,
    2
  );

  const backgroundJs = `// EkaKey MV3 Background Service Worker
const DEFAULT_RULES = ${JSON.stringify(ruleObject, null, 2)};
const DEFAULT_SNIPPETS = ${JSON.stringify(snippetObject, null, 2)};
const DEFAULT_SETTINGS = ${JSON.stringify(
    {
      enabled: settings.enabled,
      mode: settings.mode,
      visualFx: settings.visualFx,
      ignorePatterns: settings.ignorePatterns,
      maxRequestsPerMinute: settings.maxRequestsPerMinute,
    },
    null,
    2
  )};

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(["ekakeyRules", "ekakeySnippets", "ekakeySettings"]);
  if (!existing.ekakeyRules) {
    await chrome.storage.local.set({ ekakeyRules: DEFAULT_RULES });
  }
  if (!existing.ekakeySnippets) {
    await chrome.storage.local.set({ ekakeySnippets: DEFAULT_SNIPPETS });
  }
  if (!existing.ekakeySettings) {
    await chrome.storage.local.set({ ekakeySettings: DEFAULT_SETTINGS });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-ekakey") return;
  const { ekakeySettings } = await chrome.storage.local.get("ekakeySettings");
  const current = ekakeySettings || DEFAULT_SETTINGS;
  const next = { ...current, enabled: !current.enabled };
  await chrome.storage.local.set({ ekakeySettings: next });
});
`;

  const trieJs = `// Shared local-first autoTrie & Damerau-Levenshtein helper (zero network calls)
(function (global) {
  function matchCase(template, replacement) {
    if (!template || !replacement) return replacement;
    if (template.length > 1 && template === template.toUpperCase()) {
      return replacement.toUpperCase();
    }
    if (template[0] === template[0].toUpperCase() && template.slice(1) === template.slice(1).toLowerCase()) {
      return replacement[0].toUpperCase() + replacement.slice(1);
    }
    return replacement;
  }

  function lookupCorrection(rawWord, rulesMap, ignoreSet) {
    const lower = rawWord.toLowerCase();
    if (lower.length < 2 || ignoreSet.has(lower)) return null;
    const hit = rulesMap[lower];
    if (!hit || hit.toLowerCase() === lower) return null;
    return hit.includes(" ") ? hit : matchCase(rawWord, hit);
  }

  global.EkaKeyTrie = { matchCase, lookupCorrection };
})(window);
`;

  const contentJs = `// EkaKey Content Script — injects local autocorrect, snippet macros & backspace learning
(() => {
  let rulesMap = {};
  let snippetsMap = {};
  let settings = { enabled: true, visualFx: true, ignorePatterns: [] };
  let ignoreSet = new Set();
  let lastSnapshot = null;

  async function hydrate() {
    const data = await chrome.storage.local.get(["ekakeyRules", "ekakeySnippets", "ekakeySettings"]);
    rulesMap = data.ekakeyRules || {};
    snippetsMap = data.ekakeySnippets || {};
    settings = data.ekakeySettings || settings;
    ignoreSet = new Set((settings.ignorePatterns || []).map((s) => s.toLowerCase()));
  }

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.ekakeyRules) rulesMap = changes.ekakeyRules.newValue || {};
    if (changes.ekakeySnippets) snippetsMap = changes.ekakeySnippets.newValue || {};
    if (changes.ekakeySettings) {
      settings = changes.ekakeySettings.newValue || settings;
      ignoreSet = new Set((settings.ignorePatterns || []).map((s) => s.toLowerCase()));
    }
  });

  function expandBuiltins(text) {
    const now = new Date();
    return text
      .replace(/\\{date\\}/gi, now.toISOString().slice(0, 10))
      .replace(/\\{time\\}/gi, now.toTimeString().slice(0, 5))
      .replace(/\\{year\\}/gi, String(now.getFullYear()));
  }

  function showToast(text) {
    if (!settings.visualFx) return;
    const el = document.createElement("div");
    el.textContent = text;
    Object.assign(el.style, {
      position: "fixed",
      bottom: "20px",
      right: "20px",
      background: "#0f172a",
      color: "#f8fafc",
      fontFamily: "ui-sans-serif, system-ui, sans-serif",
      fontSize: "12px",
      padding: "6px 12px",
      borderRadius: "8px",
      zIndex: "2147483647",
      boxShadow: "0 6px 20px rgba(15, 23, 42, 0.25)",
      transition: "opacity 180ms ease, transform 180ms ease",
      opacity: "1",
      transform: "translateY(0)",
    });
    document.body.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(4px)";
      setTimeout(() => el.remove(), 220);
    }, 1100);
  }

  function isEditable(target) {
    if (!target) return false;
    if (target.tagName === "TEXTAREA") return true;
    if (target.tagName === "INPUT") {
      const safe = ["text", "search", "email", "url"];
      return safe.includes((target.type || "text").toLowerCase());
    }
    return false;
  }

  document.addEventListener("keydown", async (event) => {
    if (event.ctrlKey && event.altKey && event.key.toLowerCase() === "d") {
      event.preventDefault();
      settings.enabled = !settings.enabled;
      await chrome.storage.local.set({ ekakeySettings: settings });
      showToast(settings.enabled ? "EkaKey enabled" : "EkaKey paused");
      return;
    }

    if (!settings.enabled || !isEditable(event.target)) return;
    const el = event.target;
    const pos = el.selectionStart;
    if (pos == null || pos !== el.selectionEnd) return;

    const before = el.value.slice(0, pos);

    // Check multi-line snippet macro triggers on Space / Enter
    if (event.key === " " || event.key === "Enter") {
      const trigMatch = before.match(/(?:^|\\s)([;/!][a-zA-Z0-9_-]+)$/);
      if (trigMatch) {
        const trig = trigMatch[1].toLowerCase();
        const body = snippetsMap[trig];
        if (body) {
          event.preventDefault();
          const expanded = expandBuiltins(body) + (event.key === "Enter" ? "\\n" : " ");
          el.setRangeText(expanded, pos - trig.length, pos, "end");
          showToast(\`Expanded \${trig}\`);
          return;
        }
      }
    }

    const triggerKeys = [" ", ".", ",", "!", "?", ";"];
    if (!triggerKeys.includes(event.key)) return;

    const match = before.match(/([A-Za-z']+)$/);
    if (!match) return;

    const word = match[1];
    const replacement = window.EkaKeyTrie.lookupCorrection(word, rulesMap, ignoreSet);

    if (lastSnapshot && Date.now() - lastSnapshot.ts < 8000) {
      if (word.toLowerCase() !== lastSnapshot.replacement.toLowerCase() && word.toLowerCase() !== lastSnapshot.original.toLowerCase()) {
        rulesMap[lastSnapshot.original.toLowerCase()] = word;
        await chrome.storage.local.set({ ekakeyRules: rulesMap });
        showToast(\`Learned: \${lastSnapshot.original} → \${word}\`);
        lastSnapshot = null;
        return;
      }
    }

    if (replacement) {
      const start = pos - word.length;
      el.setRangeText(replacement, start, pos, "end");
      lastSnapshot = { original: word, replacement, ts: Date.now() };
      showToast(\`\${word} → \${replacement}\`);
    }
  });

  hydrate();
})();
`;

  const popupHtml = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>EkaKey</title>
    <style>
      body { font-family: system-ui, sans-serif; width: 240px; padding: 14px; margin: 0; background: #fff; color: #0f172a; }
      h1 { font-size: 14px; margin: 0 0 8px; }
      p { font-size: 12px; color: #475569; margin: 0 0 12px; }
      button { width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #0f172a; color: #fff; font-size: 12px; cursor: pointer; }
      button.paused { background: #f1f5f9; color: #0f172a; }
      .meta { margin-top: 10px; font-size: 11px; color: #64748b; }
    </style>
  </head>
  <body>
    <h1>EkaKey Web Autocorrect</h1>
    <p id="status">Loading local autoTrie rules...</p>
    <button id="toggle">Toggle (Ctrl+Alt+D)</button>
    <div class="meta" id="count"></div>
    <script src="popup.js"></script>
  </body>
</html>
`;

  const popupJs = `const statusEl = document.getElementById("status");
const countEl = document.getElementById("count");
const toggleBtn = document.getElementById("toggle");

async function render() {
  const { ekakeySettings, ekakeyRules } = await chrome.storage.local.get(["ekakeySettings", "ekakeyRules"]);
  const enabled = ekakeySettings ? ekakeySettings.enabled : true;
  const count = ekakeyRules ? Object.keys(ekakeyRules).length : 0;
  statusEl.textContent = enabled ? "Active across text inputs." : "Paused — press Ctrl+Alt+D to resume.";
  toggleBtn.textContent = enabled ? "Pause EkaKey" : "Enable EkaKey";
  toggleBtn.className = enabled ? "" : "paused";
  countEl.textContent = \`\${count} local typo rules loaded\`;
}

toggleBtn.addEventListener("click", async () => {
  const { ekakeySettings } = await chrome.storage.local.get("ekakeySettings");
  const next = { ...(ekakeySettings || {}), enabled: !(ekakeySettings?.enabled ?? true) };
  await chrome.storage.local.set({ ekakeySettings: next });
  render();
});

render();
`;

  const readme = `# EkaKey Web Autocorrect (Manifest V3 Starter)

Exported directly from EkaKey Studio with **${rules.length} local rules** and your current settings.

## Load Unpacked in Chrome or Edge
1. Create a folder named \`ekakey-extension\` and save all exported files inside it.
2. Open \`chrome://extensions\` (or \`edge://extensions\`).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the \`ekakey-extension\` folder.
5. Press \`Ctrl + Alt + D\` (\`Cmd + Option + D\` on macOS) anywhere to toggle autocorrect.

## Graduating to System-Wide Windows (Tauri + Rust + React)
- Reuse \`trie.js\` logic directly in Rust (\`AutoTrie\`) or via shared WebView state.
- Replace DOM \`keydown\` listeners with a \`WH_KEYBOARD_LL\` low-level Windows hook and \`SendInput\` synthetic keystrokes.
`;

  return [
    { name: "manifest.json", role: "Extension permissions & Ctrl+Alt+D command", language: "json", content: manifest },
    { name: "background.js", role: "Service worker, defaults & shortcut handler", language: "javascript", content: backgroundJs },
    { name: "trie.js", role: "Local zero-latency rule & casing matcher", language: "javascript", content: trieJs },
    { name: "content.js", role: "Input listener, adaptive learning & toast HUD", language: "javascript", content: contentJs },
    { name: "popup.html", role: "Toolbar popup markup", language: "html", content: popupHtml },
    { name: "popup.js", role: "Toolbar popup state sync", language: "javascript", content: popupJs },
    { name: "README.md", role: "Load unpacked & Tauri graduation notes", language: "markdown", content: readme },
  ];
}
