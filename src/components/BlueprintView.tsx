import React, { useState } from "react";

type TargetOs = "windows" | "macos" | "linux";

const OS_SPECS: Record<
  TargetOs,
  {
    label: string;
    priority: string;
    hookApi: string;
    injectApi: string;
    caretApi: string;
    permissions: string;
    notes: string;
    snippet: string;
  }
> = {
  windows: {
    label: "Windows",
    priority: "Primary target",
    hookApi: "SetWindowsHookExW(WH_KEYBOARD_LL)",
    injectApi: "SendInput (KEYBDINPUT + UNICODE)",
    caretApi: "UI Automation TextPattern / GetGUIThreadInfo",
    permissions: "No admin needed for standard apps (UIPI limits elevated windows)",
    notes:
      "Always inspect KBDLLHOOKSTRUCT.flags for LLKHF_INJECTED before buffering a keystroke so your own SendInput backspaces and replacements never create an infinite loop.",
    snippet: `#[cfg(target_os = "windows")]
pub struct WindowsHook;

impl KeyboardHook for WindowsHook {
    fn start(&mut self, tx: Sender<KeyEvent>) -> Result<()> {
        // 1. Install WH_KEYBOARD_LL on dedicated message-loop thread
        // 2. Skip events where (kb.flags & LLKHF_INJECTED) != 0
        // 3. Emit KeyEvent { vk, unicode, is_backspace, timestamp }
        Ok(())
    }

    fn replace_word(&self, backspaces: usize, replacement: &str) -> Result<()> {
        // Send N x VK_BACK then KEYEVENTF_UNICODE chars via SendInput
        Ok(())
    }
}`,
  },
  macos: {
    label: "macOS",
    priority: "Phase 2",
    hookApi: "CGEventTapCreate (kCGSessionEventTap)",
    injectApi: "CGEventKeyboardSetUnicodeString",
    caretApi: "AXUIElement (kAXSelectedTextRangeAttribute)",
    permissions: "Accessibility & Input Monitoring consent in System Settings",
    notes:
      "Re-enable the event tap on kCGEventTapDisabledByTimeout; keep the callback under 1ms and run Trie/AI checks on a worker channel.",
    snippet: `#[cfg(target_os = "macos")]
pub struct MacHook;

impl KeyboardHook for MacHook {
    fn start(&mut self, tx: Sender<KeyEvent>) -> Result<()> {
        // Attach CGEventTap on dedicated CFRunLoop thread
        // Ignore events carrying custom magic user-data marker
        Ok(())
    }

    fn replace_word(&self, backspaces: usize, replacement: &str) -> Result<()> {
        // Post delete + Unicode CGEvent sequence tagged with magic ID
        Ok(())
    }
}`,
  },
  linux: {
    label: "Linux",
    priority: "Phase 3",
    hookApi: "evdev / libinput (Wayland-safe) or X11 XRecord",
    injectApi: "uinput virtual keyboard or XTest",
    caretApi: "AT-SPI2 accessibility tree / xdotool fallback",
    permissions: "User in input group or udev rule for /dev/uinput",
    notes:
      "Wayland isolates global key capture by design. Plan on evdev + uinput (with clear user setup docs) or ship IBus/Fcitx5 IME integration for native popup positioning.",
    snippet: `#[cfg(target_os = "linux")]
pub struct LinuxHook;

impl KeyboardHook for LinuxHook {
    fn start(&mut self, tx: Sender<KeyEvent>) -> Result<()> {
        // Open /dev/input/event* via evdev and ignore our uinput device
        Ok(())
    }

    fn replace_word(&self, backspaces: usize, replacement: &str) -> Result<()> {
        // Emit KEY_BACKSPACE + layout-aware keys via uinput
        Ok(())
    }
}`,
  },
};

const STACK_COMPARISON = [
  {
    stack: "Tauri + Rust + React",
    fit: "Recommended",
    size: "~8–15 MB",
    ram: "Low (~40–80 MB)",
    hookPower: "Direct Win32/Cocoa/evdev crates",
    codeReuse: "Shares React UI & rules with MV3 extension",
    tradeoff: "Steeper Rust curve for OS hook threads",
  },
  {
    stack: "Flutter + Win32 C++ (original EkaKey)",
    fit: "Proven Windows",
    size: "~25–45 MB",
    ram: "Moderate (~90–140 MB)",
    hookPower: "Direct Win32 C++ DLL",
    codeReuse: "Separate UI from web/browser extension",
    tradeoff: "Two UI stacks if you also want a web extension",
  },
  {
    stack: "C# / .NET + Win32 (WPF / WinUI)",
    fit: "Windows-only",
    size: "~40–90 MB (self-contained)",
    ram: "Moderate (~80–130 MB)",
    hookPower: "Excellent P/Invoke + UI Automation",
    codeReuse: "Weak macOS / Linux portability",
    tradeoff: "Fastest Windows ergonomics, hardest to go cross-OS",
  },
  {
    stack: "Python + pynput",
    fit: "Quick prototype",
    size: "~60–120 MB (bundled)",
    ram: "Higher (~120 MB+)",
    hookPower: "Good for tests, fragile globally",
    codeReuse: "None with browser extension",
    tradeoff: "Slower startup and hook timing under heavy typing",
  },
];

export const BlueprintView: React.FC = () => {
  const [selectedOs, setSelectedOs] = useState<TargetOs>("windows");
  const spec = OS_SPECS[selectedOs];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          Desktop Stack &amp; Tauri Blueprint
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          How to graduate from the browser extension into a lightweight, system-wide Windows-first desktop app using{" "}
          <strong className="font-medium text-slate-900 dark:text-slate-100">
            Tauri + Rust + React
          </strong>
          —without locking out macOS or Linux.
        </p>
      </div>

      {/* Stack Comparison Matrix */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Stack comparison for recreating EkaKey
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500 dark:text-slate-400 font-medium">
                <th className="py-2.5 px-4">Stack</th>
                <th className="py-2.5 px-4">Best for</th>
                <th className="py-2.5 px-4">Bundle size</th>
                <th className="py-2.5 px-4">OS hooks</th>
                <th className="py-2.5 px-4">Web/Extension reuse</th>
                <th className="py-2.5 px-4">Main tradeoff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {STACK_COMPARISON.map((row) => (
                <tr
                  key={row.stack}
                  className={
                    row.fit === "Recommended"
                      ? "bg-indigo-50/35 dark:bg-indigo-950/20"
                      : "hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                  }
                >
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {row.stack}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap text-slate-700 dark:text-slate-300">
                    {row.fit}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                    {row.size}
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                    {row.hookPower}
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                    {row.codeReuse}
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                    {row.tradeoff}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Shared Architecture Diagram */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Shared-core graduation path (Extension → Tauri Desktop)
        </h2>
        <pre className="text-xs leading-5 font-mono text-slate-700 dark:text-slate-300 overflow-x-auto">
{`┌──────────────────────────────────────────────────────────────────────┐
│                   Shared React + TypeScript UI                       │
│   Dictionary Rules · Ignore List · Mode Switch · Rate-Limit Shield   │
└───────────────┬──────────────────────────────────────┬───────────────┘
                │                                      │
      Today: Browser MV3                    Next: Tauri v2 Desktop
                ▼                                      ▼
┌──────────────────────────────┐      ┌────────────────────────────────┐
│   content.js + chrome.storage│      │   Rust Core Daemon (Zero GC)   │
│   · Injects floating HUD     │      │   · Native AutoTrie + SQLite   │
│   · Works in web inputs      │      │   · Hybrid Gemini client/proxy │
└──────────────────────────────┘      │   · Floating always-on-top HUD │
                                      └───────────────┬────────────────┘
                                                      │ trait KeyboardHook
                                    ┌─────────────────┼─────────────────┐
                                    ▼                 ▼                 ▼
                              Windows (Now)      macOS (Next)     Linux (Later)
                              WH_KEYBOARD_LL     CGEventTap       evdev / uinput
                              + SendInput        + AXUIElement    + AT-SPI2`}
        </pre>
      </div>

      {/* Interactive OS Hook Abstraction Inspector */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Platform hook trait inspector
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Keep OS-specific code behind one thin Rust trait so Windows ships first cleanly.
            </p>
          </div>
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-950/60">
            {(["windows", "macos", "linux"] as const).map((os) => (
              <button
                key={os}
                type="button"
                onClick={() => setSelectedOs(os)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  selectedOs === os
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {OS_SPECS[os].label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="p-4 space-y-3 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Rollout stage</div>
              <div className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                {spec.priority}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Key capture API</div>
              <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                {spec.hookApi}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Key replacement API</div>
              <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                {spec.injectApi}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Caret positioning</div>
              <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                {spec.caretApi}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Permissions</div>
              <div className="mt-0.5 text-slate-700 dark:text-slate-300 leading-5">
                {spec.permissions}
              </div>
            </div>
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 leading-5">
              {spec.notes}
            </div>
          </div>

          <div className="p-4 bg-slate-50/40 dark:bg-slate-950/30">
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-2">
              src-tauri/src/hooks/{selectedOs}.rs
            </div>
            <pre className="text-xs leading-5 font-mono text-slate-800 dark:text-slate-200 overflow-x-auto">
              <code>{spec.snippet}</code>
            </pre>
          </div>
        </div>
      </div>

      {/* Recommended Build Checklist */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            1. Keep the hook callback tiny
          </div>
          <p className="text-slate-600 dark:text-slate-400 leading-5">
            Windows removes slow <code className="font-mono">WH_KEYBOARD_LL</code> hooks after ~300ms. Push key events over a lock-free channel to a background worker thread for Trie lookup and learning.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            2. Skip password fields &amp; terminals
          </div>
          <p className="text-slate-600 dark:text-slate-400 leading-5">
            Maintain an app blocklist (e.g., <code className="font-mono">WindowsTerminal.exe</code>, password managers, IDE editors) and pause automatically whenever a password control is focused.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            3. Use a frameless, non-focus-stealing HUD
          </div>
          <p className="text-slate-600 dark:text-slate-400 leading-5">
            Configure the floating suggestion window with <code className="font-mono">WS_EX_NOACTIVATE</code> + <code className="font-mono">WS_EX_TOPMOST</code> so clicking a suggestion never steals focus from Discord, Slack, or Notepad.
          </p>
        </div>
      </div>
    </div>
  );
};
