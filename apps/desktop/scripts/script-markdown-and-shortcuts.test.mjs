import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  hasRichClipboardHtml,
  hasRichScriptHtmlTags,
  isBlockScriptMarkdown,
  looksLikeScriptMarkdown,
  markdownInlineToScriptHtml,
  markdownToScriptHtml,
  normalizeScriptHtmlMarkdown
} from "../src/script-markdown.ts";
import { stripScriptHtmlToPlainText } from "../src/shared.ts";
import {
  getNewWindowShortcutLabel,
  getWorkspaceTabAriaKeyShortcut,
  getWorkspaceTabShortcutLabel,
  isNewWindowShortcut,
  resolveWorkspaceTabShortcut
} from "../src/workspace-shortcuts.ts";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const desktopRoot = resolve(scriptsDir, "..");

test("markdownToScriptHtml renders Chinese Markdown headings, blockquotes, CJK bold, dividers, lists, and code", () => {
  const input = [
    "# 独立开发者怎么用「产品库 + 开源 Skill + 实时数据」，用 AI 跑通产品调研、增长和营销",
    "",
    "> **改版核心**：彻底去掉“一上来先讲产品介绍”的说明书味，改用**利他思维**——实打实跑通**产品调研、SEO 增长、AI 搜索 (GEO) 和官网文案**；",
    "> **预计实长**：约 **8 分钟**（严格控制 10 分钟内）",
    "",
    "---",
    "",
    "## 01 | 开场：写代码只要一个周末，为什么卡死在增长？（0:40）",
    "",
    "**第一，先查验证收入产品库，别上来就烧数据费。**只盯 1 到 5 个人。",
    "中文**(GEO)**分析，还有**10%**的增长和**带 `code**not**bold` 的加粗**测试。",
    "",
    "- 列表项 1：**重点**",
    "- 列表项 2：~~旧方案~~ 与 [BizPeel](https://bizpeel.com)",
    "",
    "```ts",
    "const x = **not bold**;",
    "```"
  ].join("\n");

  const html = markdownToScriptHtml(input);
  assert.match(html, /<h1>独立开发者怎么用「产品库 \+ 开源 Skill \+ 实时数据」，用 AI 跑通产品调研、增长和营销<\/h1>/);
  assert.match(html, /<blockquote><p><strong>改版核心<\/strong>：[\s\S]*<strong>利他思维<\/strong>[\s\S]*<br><strong>预计实长<\/strong>：约 <strong>8 分钟<\/strong>/);
  assert.match(html, /<hr>/);
  assert.match(html, /<h2>01 \| 开场：写代码只要一个周末，为什么卡死在增长？（0:40）<\/h2>/);
  assert.match(html, /<strong>第一，先查验证收入产品库，别上来就烧数据费。<\/strong>只盯 1 到 5 个人。/);
  assert.match(html, /中文<strong>\(GEO\)<\/strong>分析/);
  assert.match(html, /<strong>10%<\/strong>的增长/);
  assert.match(html, /<strong>带 <code>code\*\*not\*\*bold<\/code> 的加粗<\/strong>测试/);
  assert.match(html, /<ul><li>列表项 1：<strong>重点<\/strong><\/li><li>列表项 2：<del>旧方案<\/del> 与 <a href="https:\/\/bizpeel\.com">BizPeel<\/a><\/li><\/ul>/);
  assert.match(html, /<pre><code class="language-ts">const x = \*\*not bold\*\*;\n<\/code><\/pre>/);
});

test("markdownToScriptHtml preserves plain-text compatibility, A-Roll <A> tags, and blocks XSS", () => {
  assert.equal(markdownToScriptHtml("第一段\n\n第二段 <A>"), "<p>第一段</p><p>第二段 &lt;A&gt;</p>");
  assert.equal(markdownToScriptHtml("开场白\n\n第二段"), "<p>开场白</p><p>第二段</p>");
  assert.equal(
    markdownToScriptHtml("## 01 | 开场\n\n<A>**重点口播**</A>"),
    "<h2>01 | 开场</h2><p>&lt;A&gt;<strong>重点口播</strong>&lt;/A&gt;</p>"
  );
  const xss = markdownToScriptHtml('<script>alert(1)</script>\n\n[bad](javascript:alert(1))');
  assert.doesNotMatch(xss, /<script>/i);
  assert.doesNotMatch(xss, /javascript:/i);
  assert.match(xss, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(xss, /<p>bad<\/p>/);
});

test("normalizeScriptHtmlMarkdown upgrades legacy <p>-wrapped Markdown while keeping rich and plain HTML untouched", () => {
  const legacyMarkdownHtml =
    "<p># 主标题</p><p>&gt; **改版核心**：利他思维<br>&gt; **预计实长**：约 **8 分钟**</p><p>---</p><p>## 01 | 开场</p><p>正文**重点**内容</p>";
  const upgraded = normalizeScriptHtmlMarkdown(legacyMarkdownHtml);
  assert.match(upgraded, /^<h1>主标题<\/h1><blockquote><p><strong>改版核心<\/strong>：利他思维<br><strong>预计实长<\/strong>：约 <strong>8 分钟<\/strong><\/p><\/blockquote><hr><h2>01 \| 开场<\/h2><p>正文<strong>重点<\/strong>内容<\/p>$/);

  const plainParagraphHtml = "<p>第一段普通脚本</p><p>第二段 &lt;A&gt;口播&lt;/A&gt;</p>";
  assert.equal(normalizeScriptHtmlMarkdown(plainParagraphHtml), plainParagraphHtml);

  const alreadyRichHtml = "<h1>已渲染标题</h1><p><strong>加粗</strong>与普通文字</p>";
  assert.equal(hasRichScriptHtmlTags(alreadyRichHtml), true);
  assert.equal(normalizeScriptHtmlMarkdown(alreadyRichHtml), alreadyRichHtml);

  assert.equal(normalizeScriptHtmlMarkdown("<p> </p>"), "<p> </p>");
  assert.equal(normalizeScriptHtmlMarkdown("# 裸 Markdown\n\n**加粗**"), "<h1>裸 Markdown</h1><p><strong>加粗</strong></p>");
});

test("clipboard Markdown paste helpers distinguish rich HTML from syntax-highlighted plain wrappers and inline vs block", () => {
  assert.equal(hasRichClipboardHtml("<div><span># Title</span></div>"), false);
  assert.equal(hasRichClipboardHtml("<meta charset='utf-8'><pre># Title</pre>"), true);
  assert.equal(hasRichClipboardHtml("<h1>Title</h1><p><strong>Bold</strong></p>"), true);
  assert.equal(looksLikeScriptMarkdown("**重点词**"), true);
  assert.equal(isBlockScriptMarkdown("**重点词**"), false);
  assert.equal(markdownInlineToScriptHtml("**重点词**"), "<strong>重点词</strong>");
  assert.equal(isBlockScriptMarkdown("## 小标题"), true);
  assert.equal(isBlockScriptMarkdown("第一行\n第二行"), true);
  assert.equal(looksLikeScriptMarkdown("普通的一句口播，没有 Markdown 符号。"), false);
});

test("stripScriptHtmlToPlainText produces clean TTS text from both legacy Markdown HTML and rendered HTML", () => {
  const legacy = "<p># 标题</p><p>&gt; **改版核心**：改用**利他思维**——很直接。</p><p>---</p><p>## 01 | 开场</p>";
  const plain = stripScriptHtmlToPlainText(legacy);
  assert.equal(plain, "标题\n改版核心：改用利他思维——很直接。\n01 | 开场");
  assert.doesNotMatch(plain, /[#>*]|---/);
});

test("resolveWorkspaceTabShortcut maps Cmd+1/2/3 on macOS, Ctrl+1/2/3 on Windows/Linux, and Ctrl+Tab cycling safely", () => {
  const base = { key: "", code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };

  // macOS Cmd+1/2/3
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "1", code: "Digit1", metaKey: true }, "assets", true), "script");
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "2", code: "Digit2", metaKey: true }, "script", true), "storyboard");
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "3", code: "Digit3", metaKey: true }, "script", true), "assets");
  // macOS ignores Ctrl+1 and Cmd+Alt+1 (TipTap heading) and Cmd+Shift+1
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "1", code: "Digit1", ctrlKey: true }, "assets", true), null);
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "1", code: "Digit1", metaKey: true, altKey: true }, "assets", true), null);
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "1", code: "Digit1", metaKey: true, shiftKey: true }, "assets", true), null);

  // Windows / Linux Ctrl+1/2/3
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "1", code: "Digit1", ctrlKey: true }, "assets", false), "script");
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "2", code: "Digit2", ctrlKey: true }, "script", false), "storyboard");
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "3", code: "Digit3", ctrlKey: true }, "script", false), "assets");
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "1", code: "Digit1", metaKey: true }, "assets", false), null);

  // Cross-platform Ctrl+Tab / Ctrl+Shift+Tab cycling
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "Tab", code: "Tab", ctrlKey: true }, "script", true), "storyboard");
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "Tab", code: "Tab", ctrlKey: true }, "assets", true), "script");
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "Tab", code: "Tab", ctrlKey: true, shiftKey: true }, "script", false), "assets");

  // Guard IME composing, bare digits, and already-handled events
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "1", code: "Digit1", metaKey: true, isComposing: true }, "assets", true), null);
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "1", code: "Digit1", metaKey: true, keyCode: 229 }, "assets", true), null);
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "1", code: "Digit1", metaKey: true, defaultPrevented: true }, "assets", true), null);
  assert.equal(resolveWorkspaceTabShortcut({ ...base, key: "1", code: "Digit1" }, "assets", true), null);

  // Labels & ARIA shortcuts
  assert.equal(getWorkspaceTabShortcutLabel("script", true), "⌘1");
  assert.equal(getWorkspaceTabShortcutLabel("storyboard", true), "⌘2");
  assert.equal(getWorkspaceTabShortcutLabel("assets", true), "⌘3");
  assert.equal(getWorkspaceTabShortcutLabel("storyboard", false), "Ctrl+2");
  assert.equal(getWorkspaceTabAriaKeyShortcut("assets", true), "Meta+3");
  assert.equal(getWorkspaceTabAriaKeyShortcut("assets", false), "Control+3");
});

test("StoryboardPresentationDialog 朗读本镜 button restarts current shot narration and video from 0:00", () => {
  const appSource = readFileSync(resolve(desktopRoot, "src/renderer/src/App.tsx"), "utf8");
  assert.match(
    appSource,
    /function playCurrentShotWithNarration\(\s*frame: PresentationFrame,\s*options: \{ restartFromBeginning\?: boolean \} = \{\}\s*\)/
  );
  assert.match(
    appSource,
    /const startOffset = restartFromBeginning \? 0 : resolveCurrentShotSpeechOffset\(frame\);/
  );
  assert.match(
    appSource,
    /const shouldResetVideo =\s*frameHasVideo && \(restartFromBeginning \|\| \(isStageVideoAtEnd\(stageVideoRef\.current\) && startOffset === 0\)\);/
  );
  assert.match(
    appSource,
    /function toggleFrameSpeech\(\)[\s\S]*?playCurrentShotWithNarration\(currentFrame,\s*\{\s*restartFromBeginning:\s*true\s*\}\);/
  );
  // Video control play & scrub handlers still sync with current video offset instead of forcing restart
  assert.match(
    appSource,
    /function handleStageVideoPlay[\s\S]*?playCurrentShotWithNarration\(currentFrame\);/
  );
  assert.match(
    appSource,
    /function handleStageVideoSeeked[\s\S]*?playCurrentShotWithNarration\(currentFrame\);/
  );
  // Presentation description panel exposes a vertical resize handle & hover tab tooltip
  assert.match(appSource, /className=\{cn\("storyboard-presentation-description-resize-handle"/);
  assert.match(appSource, /className="workspace-tab-tooltip"/);
});

test("multi-window shortcuts, query-param project routing, and script read-aloud playback rates (0.75x–2x)", () => {
  const base = { key: "", code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
  // macOS accepts Cmd+N and Cmd+Shift+N, but never Ctrl+N (Emacs cursor down)
  assert.equal(isNewWindowShortcut({ ...base, key: "n", code: "KeyN", metaKey: true }, true), true);
  assert.equal(isNewWindowShortcut({ ...base, key: "N", code: "KeyN", metaKey: true, shiftKey: true }, true), true);
  assert.equal(isNewWindowShortcut({ ...base, key: "n", code: "KeyN", ctrlKey: true }, true), false);
  // Windows / Linux accepts Ctrl+Shift+N
  assert.equal(isNewWindowShortcut({ ...base, key: "N", code: "KeyN", ctrlKey: true, shiftKey: true }, false), true);
  assert.equal(isNewWindowShortcut({ ...base, key: "n", code: "KeyN", ctrlKey: true }, false), false);
  assert.equal(getNewWindowShortcutLabel(true), "⌘N");
  assert.equal(getNewWindowShortcutLabel(false), "Ctrl+Shift+N");

  const appSource = readFileSync(resolve(desktopRoot, "src/renderer/src/App.tsx"), "utf8");
  const mainSource = readFileSync(resolve(desktopRoot, "src/main/index.ts"), "utf8");

  // Multi-window registry in main process + open-new-window IPC + query routing
  assert.match(mainSource, /const appWindows = new Set<BrowserWindow>\(\);/);
  assert.match(mainSource, /ipcMain\.handle\("mkboard:open-new-window"/);
  assert.match(appSource, /function parseAppRoute\(pathname: string, search\?: string\)/);
  assert.match(appSource, /params\.get\("projectId"\)/);
  assert.match(appSource, /className="project-card-newwin-trigger"/);
  assert.match(appSource, /className="workspace-new-window-button"/);

  // ScriptPanel read-aloud speed selector supporting 0.75x, 1x, 1.25x, 1.5x, 2x
  assert.match(appSource, /const scriptSpeechPlaybackRates = \[0\.75, 1, 1\.25, 1\.5, 2\] as const;/);
  assert.match(appSource, /className=\{cn\("script-speech-rate-button"/);
  assert.match(appSource, /formatSpeechDuration\(readDurationSeconds \/ playbackRate\)/);
});
