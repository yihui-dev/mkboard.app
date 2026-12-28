import type { WorkspaceTab } from "./shared";

export const WORKSPACE_TAB_SHORTCUT_ORDER: readonly WorkspaceTab[] = ["script", "storyboard", "assets"] as const;

export type WorkspaceShortcutKeyEvent = {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  keyCode?: number;
};

export function isMacPlatform(platformHint?: string): boolean {
  if (typeof platformHint === "string") {
    return /mac|iphone|ipad|ipod/i.test(platformHint);
  }
  if (typeof navigator === "undefined") return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || "");
}

export function getWorkspaceTabShortcutLabel(tab: WorkspaceTab, isMac: boolean): string {
  const index = WORKSPACE_TAB_SHORTCUT_ORDER.indexOf(tab);
  const digit = index >= 0 ? index + 1 : 1;
  return isMac ? `⌘${digit}` : `Ctrl+${digit}`;
}

export function getWorkspaceTabAriaKeyShortcut(tab: WorkspaceTab, isMac: boolean): string {
  const index = WORKSPACE_TAB_SHORTCUT_ORDER.indexOf(tab);
  const digit = index >= 0 ? index + 1 : 1;
  return isMac ? `Meta+${digit}` : `Control+${digit}`;
}

/**
 * Resolves workspace tab-switching shortcuts:
 * - macOS: Cmd+1 / Cmd+2 / Cmd+3 -> script / storyboard / assets
 * - Windows / Linux: Ctrl+1 / Ctrl+2 / Ctrl+3 -> script / storyboard / assets
 * - Cross-platform: Ctrl+Tab / Ctrl+Shift+Tab -> next / previous tab
 *
 * Intentionally ignores Alt/Shift digit combinations (e.g. TipTap headings Cmd+Alt+1..4)
 * and active IME composition.
 */
export function resolveWorkspaceTabShortcut(
  event: WorkspaceShortcutKeyEvent,
  currentTab: WorkspaceTab,
  isMac: boolean
): WorkspaceTab | null {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
    return null;
  }

  const hasPrimaryModifier = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (hasPrimaryModifier && !event.altKey && !event.shiftKey) {
    if (event.code === "Digit1" || event.key === "1") return "script";
    if (event.code === "Digit2" || event.key === "2") return "storyboard";
    if (event.code === "Digit3" || event.key === "3") return "assets";
  }

  if (event.ctrlKey && !event.metaKey && !event.altKey && (event.key === "Tab" || event.code === "Tab")) {
    const currentIndex = WORKSPACE_TAB_SHORTCUT_ORDER.indexOf(currentTab);
    const safeIndex = currentIndex >= 0 ? currentIndex : 0;
    const step = event.shiftKey ? -1 : 1;
    const nextIndex = (safeIndex + step + WORKSPACE_TAB_SHORTCUT_ORDER.length) % WORKSPACE_TAB_SHORTCUT_ORDER.length;
    return WORKSPACE_TAB_SHORTCUT_ORDER[nextIndex];
  }

  return null;
}

export function getNewWindowShortcutLabel(isMac: boolean): string {
  return isMac ? "⌘N" : "Ctrl+Shift+N";
}

export function isNewWindowShortcut(event: WorkspaceShortcutKeyEvent, isMac: boolean): boolean {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey) {
    return false;
  }
  const isKeyN = event.code === "KeyN" || event.key.toLowerCase() === "n";
  if (!isKeyN) return false;
  if (isMac) {
    return event.metaKey && !event.ctrlKey;
  }
  return event.ctrlKey && !event.metaKey && event.shiftKey;
}
