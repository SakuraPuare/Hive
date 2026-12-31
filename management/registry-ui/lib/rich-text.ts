import DOMPurify from 'dompurify';

/**
 * Rich-text helpers shared by the editor, renderer and ticket forms.
 *
 * Content is stored as a tiny HTML subset (paragraphs, inline emphasis, lists,
 * quotes, code and links). Historical tickets contain plain text — every
 * consumer must keep rendering those readably.
 */

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike',
  'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'span', 'a',
];

const ALLOWED_ATTR = ['href', 'title', 'target', 'rel'];

const HTML_TAG_RE = /<[a-zA-Z][^>]*>/;
const BLOCK_TAG_RE = /<(p|ul|ol|blockquote|pre|h[1-6]|div)\b/i;
const BLOCK_NAMES: Record<string, true> = {
  P: true, DIV: true, LI: true, BLOCKQUOTE: true, PRE: true,
  H1: true, H2: true, H3: true, H4: true, H5: true, H6: true, TR: true,
};
const SAFE_HREF_RE = /^(https?:|mailto:|\/|#)/i;

function decodeHtmlEntities(text: string): string {
  if (typeof document !== 'undefined') {
    const el = document.createElement('textarea');
    el.innerHTML = text;
    return el.value;
  }
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
}

/** Tag-stripping fallback for environments where DOMPurify is unavailable (SSR). */
function plainTextFromHtml(html: string): string {
  if (!html) return '';
  if (!HTML_TAG_RE.test(html)) return html.replace(/\u00a0/g, ' ').trim();
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|blockquote|pre|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  return decodeHtmlEntities(withBreaks)
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Sanitize rich-text HTML against the strict allow-list and harden every link
 * (`target="_blank"` + `rel="noopener noreferrer"`).
 *
 * Browser contenteditable often emits `<div>` line containers; they are mapped
 * to `<p>` before sanitising so paragraph breaks survive the allow-list.
 */
export function sanitizeRichText(html: string): string {
  if (!html) return '';
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    !DOMPurify.isSupported
  ) {
    return plainTextFromHtml(html);
  }

  const normalized = html
    .replace(/<div(?:\s[^>]*)?>/gi, '<p>')
    .replace(/<\/div\s*>/gi, '</p>');

  const clean = DOMPurify.sanitize(normalized, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: true,
  });

  const tpl = document.createElement('template');
  tpl.innerHTML = clean;
  tpl.content.querySelectorAll('a').forEach((anchor) => {
    const href = anchor.getAttribute('href');
    if (href && !SAFE_HREF_RE.test(href.trim())) {
      anchor.removeAttribute('href');
    }
    anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer');
  });
  return tpl.innerHTML;
}

/** Convert rich-text (or legacy plain-text) HTML into readable plain text. */
export function richTextToPlainText(html: string): string {
  if (!html) return '';
  if (!HTML_TAG_RE.test(html)) return html.replace(/\u00a0/g, ' ').trim();
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return plainTextFromHtml(html);
  }

  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  tpl.content.querySelectorAll('script,style').forEach((node) => node.remove());

  const walk = (node: Node): string => {
    if (node.nodeType === 3) {
      return (node.nodeValue ?? '').replace(/\u00a0/g, ' ');
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return '';
    if (node.nodeType === 1 && (node as Element).tagName === 'BR') return '\n';
    const inner = Array.from(node.childNodes).map(walk).join('');
    if (node.nodeType === 1 && BLOCK_NAMES[(node as Element).tagName]) {
      return `${inner}\n`;
    }
    return inner;
  };

  return walk(tpl.content)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** True when the HTML carries no visible text (empty paragraphs / line breaks). */
export function isRichTextEmpty(html: string): boolean {
  if (!html) return true;
  return richTextToPlainText(html).trim().length === 0;
}

/**
 * Canonical HTML for storage: sanitized, and wrapped in a `<p>` when the user
 * typed bare inline content so every stored ticket/reply keeps a paragraph.
 */
export function normalizeRichText(html: string): string {
  const clean = sanitizeRichText(html).trim();
  if (!clean || isRichTextEmpty(clean)) return '';
  if (BLOCK_TAG_RE.test(clean)) return clean;
  return `<p>${clean.replace(/\r?\n/g, '<br>')}</p>`;
}
