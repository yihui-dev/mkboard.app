import { Marked, type Tokens } from "marked";

const CJK_OR_FULLWIDTH_CHAR = /[\u3000-\u303F\uFF00-\uFFEF\u2014\u2018-\u201F\u4E00-\u9FFF]/u;
const EDGE_PUNCTUATION = /^[\p{P}\p{S}]|[\p{P}\p{S}]$/u;

const RICH_SCRIPT_HTML_TAG_PATTERN =
  /<(?:h[1-6]|blockquote|ul|ol|li|hr|strong|b|em|i|s|del|code|pre|u|table|thead|tbody|tr|th|td)\b|<a\b[^>]*\bhref\s*=/iu;

const ANY_HTML_TAG_EXCEPT_A_ROLL_PATTERN = /<(?!\/?a(?:\s*>|$))[a-z!/][^>]*>/iu;

const BLOCK_MARKDOWN_PATTERNS = [
  /^\s{0,3}#{1,6}\s+\S/m,
  /^\s{0,3}>\s+\S/m,
  /^\s{0,3}(?:---+|\*\*\*+|___+)\s*$/m,
  /^\s{0,3}[-*+]\s+\S/m,
  /^\s{0,3}1\.\s+\S/m,
  /(?:^\s{0,3}\d+\.\s+\S.*(?:\n|$)){2,}/m,
  /^\s{0,3}(?:```|~~~)/m
];

const INLINE_MARKDOWN_PATTERNS = [
  /\*\*(?!\s)(?:[^\n*]|(?<!\*)\*(?!\*))+(?<!\s)\*\*/,
  /(?<!\w)__(?!\s)[^\n_]+(?<!\s)__(?!\w)/,
  /~~(?!\s)[^~\n]+(?<!\s)~~/,
  /`[^`\n]+`/,
  /\[[^\]\n]+\]\((?:https?:\/\/|mailto:)[^)\s]+\)/i,
  /(?<!\*)\*(?!\s|\*)[^*\n]+(?<!\s|\*)\*(?!\*)/
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function unescapeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&amp;/gi, "&");
}

function isSafeLinkHref(href: string | null | undefined): href is string {
  if (!href) return false;
  const trimmed = href.trim();
  return /^(?:https?:\/\/|mailto:)/i.test(trimmed);
}

/**
 * Isolated Marked instance tailored for MkBoard video scripts:
 * - GFM + single-newline `<br>` breaks (matching how scripts are authored)
 * - Escapes raw HTML tokens so `<A>...</A>` A-Roll markers remain visible text and raw HTML/XSS cannot inject
 * - Handles CJK punctuation flanking `**...**` (CommonMark breaks `**中文。**中文` and `中文**「词」**`)
 * - Restricts link hrefs to safe schemes (`http:`, `https:`, `mailto:`)
 */
export const scriptMarked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag) {
      const raw = token.raw ?? token.text ?? "";
      const escaped = escapeHtml(raw);
      if ("block" in token && token.block) {
        const trimmed = escaped.trim();
        return trimmed ? `<p>${trimmed.replace(/\n/g, "<br>")}</p>\n` : "";
      }
      return escaped;
    },
    link(token: Tokens.Link) {
      const label = this.parser.parseInline(token.tokens);
      if (!isSafeLinkHref(token.href)) {
        return label;
      }
      const titleAttr = token.title ? ` title="${escapeHtml(token.title)}"` : "";
      return `<a href="${escapeHtml(token.href.trim())}"${titleAttr}>${label}</a>`;
    },
    image(token: Tokens.Image) {
      return escapeHtml(token.text || token.href || "");
    }
  },
  extensions: [
    {
      name: "cjkStrong",
      level: "inline",
      start(src: string) {
        const index = src.indexOf("**");
        return index >= 0 ? index : undefined;
      },
      tokenizer(src: string) {
        if (!src.startsWith("**") || src.startsWith("***")) return undefined;
        let i = 2;
        while (i < src.length - 1) {
          if (src[i] === "\\") {
            i += 2;
            continue;
          }
          if (src[i] === "\n" && src[i + 1] === "\n") return undefined;
          if (src[i] === "`") {
            let ticks = 0;
            while (src[i + ticks] === "`") ticks += 1;
            const closeIndex = src.indexOf("`".repeat(ticks), i + ticks);
            i = closeIndex === -1 ? i + ticks : closeIndex + ticks;
            continue;
          }
          if (src[i] === "*" && src[i + 1] === "*") {
            const inner = src.slice(2, i);
            if (!inner || /^\s|\s$/u.test(inner)) return undefined;
            const nextChar = src[i + 2] ?? "";
            const needsCjkOrPunctFix =
              CJK_OR_FULLWIDTH_CHAR.test(inner) ||
              CJK_OR_FULLWIDTH_CHAR.test(nextChar) ||
              EDGE_PUNCTUATION.test(inner);
            if (!needsCjkOrPunctFix) return undefined;
            return {
              type: "strong",
              raw: src.slice(0, i + 2),
              text: inner,
              tokens: this.lexer.inlineTokens(inner)
            };
          }
          i += 1;
        }
        return undefined;
      }
    }
  ]
});

function compactBlockHtmlWhitespace(html: string): string {
  const preBlocks: string[] = [];
  const withPlaceholders = html.replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, (match) => {
    const index = preBlocks.push(match) - 1;
    return `<!--MKBOARD_PRE_${index}-->`;
  });
  const compacted = withPlaceholders.replace(/>\n+(?=<)/g, ">").trim();
  return compacted.replace(/<!--MKBOARD_PRE_(\d+)-->/g, (_match, idx) => preBlocks[Number(idx)] ?? "");
}

export function looksLikeScriptMarkdown(text: string): boolean {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return false;
  return (
    BLOCK_MARKDOWN_PATTERNS.some((pattern) => pattern.test(normalized)) ||
    INLINE_MARKDOWN_PATTERNS.some((pattern) => pattern.test(normalized))
  );
}

export function isBlockScriptMarkdown(text: string): boolean {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return false;
  if (normalized.includes("\n")) return true;
  return BLOCK_MARKDOWN_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function hasRichScriptHtmlTags(html: string): boolean {
  return RICH_SCRIPT_HTML_TAG_PATTERN.test(html);
}

export function hasRichClipboardHtml(html: string): boolean {
  if (!html || !html.trim()) return false;
  return RICH_SCRIPT_HTML_TAG_PATTERN.test(html);
}

export function markdownToScriptHtml(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) return "";
  const rendered = scriptMarked.parse(normalized, { async: false });
  return compactBlockHtmlWhitespace(rendered);
}

export function markdownInlineToScriptHtml(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "";
  return scriptMarked.parseInline(normalized, { async: false });
}

function extractPlainTextFromSimpleParagraphHtml(html: string): string {
  const withNewlines = html
    .replace(/\r\n?/g, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div)\s*>\s*<(?:p|div)(?:\s[^>]*)?>/gi, "\n\n")
    .replace(/<\/?(?:p|div)(?:\s[^>]*)?>/gi, "");
  return unescapeHtmlEntities(withNewlines).trim();
}

/**
 * Automatically upgrades legacy plain-`<p>`-wrapped Markdown or raw Markdown text
 * into semantic HTML while leaving already-formatted rich HTML and non-Markdown
 * plain-paragraph scripts untouched.
 */
export function normalizeScriptHtmlMarkdown(html: string): string {
  if (!html || !html.trim()) return html;
  if (hasRichScriptHtmlTags(html)) return html;

  if (!ANY_HTML_TAG_EXCEPT_A_ROLL_PATTERN.test(html)) {
    const converted = markdownToScriptHtml(html);
    return converted || html;
  }

  // Only simple wrapper tags (<p>, <br>, <div>) exist. Check if their text is raw Markdown.
  const withoutSimpleWrappers = html.replace(/<\/?(?:p|div|br)(?:\s[^>]*)?\/?>/gi, "");
  if (ANY_HTML_TAG_EXCEPT_A_ROLL_PATTERN.test(withoutSimpleWrappers)) {
    return html;
  }

  const extracted = extractPlainTextFromSimpleParagraphHtml(html);
  if (!extracted || !looksLikeScriptMarkdown(extracted)) {
    return html;
  }

  const converted = markdownToScriptHtml(extracted);
  return converted || html;
}
