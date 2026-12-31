'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  Code,
  Link2,
  Eraser,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { richTextToPlainText, sanitizeRichText } from '@/lib/rich-text';

export interface RichTextEditorProps {
  id?: string;
  /** HTML string (sanitized subset) — controlled. */
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  /** CSS min-height for the editable area. */
  minHeight?: string;
  disabled?: boolean;
  /** Max plain-text characters (HTML markup does not count). */
  maxLength?: number;
  submitHint?: React.ReactNode;
  /** Invoked on ⌘/Ctrl+Enter. */
  onSubmit?: () => void;
  className?: string;
  autoFocus?: boolean;
}

type ToolbarCommand = {
  key: string;
  labelKey: string;
  icon: React.ElementType;
  command?: string;
  arg?: string;
  action?: 'link' | 'code';
};

const TOOLBAR_COMMANDS: ToolbarCommand[] = [
  { key: 'bold', labelKey: 'richText.bold', icon: Bold, command: 'bold' },
  { key: 'italic', labelKey: 'richText.italic', icon: Italic, command: 'italic' },
  { key: 'underline', labelKey: 'richText.underline', icon: Underline, command: 'underline' },
  { key: 'strike', labelKey: 'richText.strike', icon: Strikethrough, command: 'strikeThrough' },
  { key: 'bulletList', labelKey: 'richText.bulletList', icon: List, command: 'insertUnorderedList' },
  { key: 'orderedList', labelKey: 'richText.orderedList', icon: ListOrdered, command: 'insertOrderedList' },
  { key: 'quote', labelKey: 'richText.quote', icon: Quote, command: 'formatBlock', arg: 'blockquote' },
  { key: 'code', labelKey: 'richText.code', icon: Code, action: 'code' },
  { key: 'link', labelKey: 'richText.link', icon: Link2, action: 'link' },
  { key: 'clearFormatting', labelKey: 'richText.clearFormatting', icon: Eraser, command: 'removeFormat' },
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function selectionInside(editor: HTMLElement): Range | null {
  if (typeof window === 'undefined') return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) return null;
  return range;
}

function placeCaretAfter(node: Node): void {
  if (typeof window === 'undefined') return;
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.setStartAfter(node);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

function insertHtmlAtSelection(editor: HTMLElement, html: string): void {
  const range = selectionInside(editor);
  if (!range) {
    editor.insertAdjacentHTML('beforeend', html);
    return;
  }
  range.deleteContents();
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const last = tpl.content.lastChild;
  range.insertNode(tpl.content);
  if (last) placeCaretAfter(last);
}

function wrapInline(editor: HTMLElement, tag: string, attrs?: Record<string, string>): void {
  const range = selectionInside(editor);
  if (!range) return;
  const el = document.createElement(tag);
  if (attrs) {
    Object.entries(attrs).forEach(([name, value]) => el.setAttribute(name, value));
  }
  if (range.collapsed) {
    el.appendChild(document.createTextNode('\u200b'));
    range.insertNode(el);
    const inner = el.firstChild;
    if (inner) {
      const r = document.createRange();
      r.setStart(inner, 1);
      r.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    return;
  }
  try {
    range.surroundContents(el);
  } catch {
    el.appendChild(range.extractContents());
    range.insertNode(el);
  }
  placeCaretAfter(el);
}

function wrapBlock(editor: HTMLElement, tag: 'ul' | 'ol' | 'blockquote'): void {
  const range = selectionInside(editor);
  if (!range) {
    editor.insertAdjacentHTML(
      'beforeend',
      tag === 'blockquote' ? '<blockquote><br></blockquote>' : `<${tag}><li><br></li></${tag}>`,
    );
    return;
  }
  const container = document.createElement(tag);
  const leaf = tag === 'blockquote' ? container : document.createElement('li');
  if (tag !== 'blockquote') container.appendChild(leaf);
  if (range.collapsed) {
    leaf.appendChild(document.createElement('br'));
  } else {
    try {
      leaf.appendChild(range.extractContents());
    } catch {
      leaf.appendChild(document.createTextNode(range.toString()));
    }
  }
  range.insertNode(container);
  placeCaretAfter(container);
}

function fallbackCommand(editor: HTMLElement, command: string, arg?: string): void {
  switch (command) {
    case 'bold':
      wrapInline(editor, 'strong');
      break;
    case 'italic':
      wrapInline(editor, 'em');
      break;
    case 'underline':
      wrapInline(editor, 'u');
      break;
    case 'strikeThrough':
      wrapInline(editor, 's');
      break;
    case 'insertUnorderedList':
      wrapBlock(editor, 'ul');
      break;
    case 'insertOrderedList':
      wrapBlock(editor, 'ol');
      break;
    case 'formatBlock':
      if ((arg ?? '').toLowerCase().replace(/[<>]/g, '') === 'blockquote') {
        wrapBlock(editor, 'blockquote');
      }
      break;
    case 'insertHTML':
      insertHtmlAtSelection(editor, arg ?? '');
      break;
    default:
      break;
  }
}

function runNativeCommand(command: string, arg?: string): boolean {
  try {
    if (typeof document.execCommand === 'function') {
      return document.execCommand(command, false, arg);
    }
  } catch {
    // jsdom / locked-down browsers — fall through to the DOM fallback.
  }
  return false;
}

/**
 * Lightweight contenteditable rich-text editor for ticket bodies and replies.
 * Controlled through an HTML string; the DOM is re-synced when the parent
 * changes `value` (including clearing a reset draft).
 */
export function RichTextEditor({
  id: idProp,
  value,
  onChange,
  placeholder,
  ariaLabel,
  minHeight = '160px',
  disabled = false,
  maxLength,
  submitHint,
  onSubmit,
  className,
  autoFocus = false,
}: RichTextEditorProps) {
  const t = useTranslations('common');
  const reactId = useId();
  const id = idProp ?? `rich-text-${reactId}`;
  const editorRef = useRef<HTMLDivElement>(null);
  const currentHtmlRef = useRef<string | null>(null);
  const [focused, setFocused] = useState(false);

  const plainText = richTextToPlainText(value);
  const isEmpty = plainText.trim().length === 0;
  const overLimit = typeof maxLength === 'number' && plainText.length > maxLength;

  // Keep the DOM in sync with external value changes (initial mount, draft
  // reset, programmatic prefill) without disturbing the caret mid-typing.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (currentHtmlRef.current === value) return;
    currentHtmlRef.current = value;
    const next = value || '';
    if (editor.innerHTML !== next) editor.innerHTML = next;
  }, [value]);

  useEffect(() => {
    if (autoFocus && !disabled) editorRef.current?.focus();
  }, [autoFocus, disabled]);

  useEffect(() => {
    // Prefer <p> over <div> for Enter-created paragraphs so stored HTML stays
    // inside the allowed tag set.
    runNativeCommand('defaultParagraphSeparator', 'p');
  }, []);

  const emitChange = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    let html = editor.innerHTML;
    if (value === '' && html === '<br>') {
      html = '';
      editor.innerHTML = '';
    }
    const plain = richTextToPlainText(html);
    if (typeof maxLength === 'number' && plain.length > maxLength) {
      const restore = currentHtmlRef.current ?? '';
      editor.innerHTML = restore;
      return;
    }
    currentHtmlRef.current = html;
    onChange(html);
  }, [maxLength, onChange, value]);

  const saveSelection = useCallback((): Range | null => {
    const editor = editorRef.current;
    if (!editor) return null;
    const range = selectionInside(editor);
    return range ? range.cloneRange() : null;
  }, []);

  const restoreSelection = useCallback((range: Range | null) => {
    if (!range || typeof window === 'undefined') return;
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(range);
  }, []);

  const insertLink = useCallback(() => {
    const editor = editorRef.current;
    if (!editor || disabled) return;
    editor.focus();
    const saved = saveSelection();
    if (typeof window === 'undefined' || typeof window.prompt !== 'function') return;
    const raw = window.prompt(t('richText.linkPrompt'), 'https://');
    if (raw === null) return;
    const trimmed = raw.trim();
    if (!trimmed) return;
    const href = /^(https?:|mailto:)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
    restoreSelection(saved);
    const hasTextSelection = !!saved && !saved.collapsed;
    if (hasTextSelection) {
      let ok = runNativeCommand('createLink', href);
      if (!ok) wrapInline(editor, 'a', { href, target: '_blank', rel: 'noopener noreferrer' });
      editor.querySelectorAll('a').forEach((anchor) => {
        const anchorHref = anchor.getAttribute('href');
        if (anchorHref && !/^(https?:|mailto:|\/|#)/i.test(anchorHref.trim())) {
          anchor.removeAttribute('href');
        }
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
      });
    } else {
      insertHtmlAtSelection(
        editor,
        `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(href)}</a>`,
      );
    }
    emitChange();
  }, [disabled, emitChange, restoreSelection, saveSelection, t]);

  const applyCommand = useCallback(
    (command: string, arg?: string) => {
      const editor = editorRef.current;
      if (!editor || disabled) return;
      editor.focus();
      const ok = runNativeCommand(command, arg);
      if (!ok) fallbackCommand(editor, command, arg);
      emitChange();
    },
    [disabled, emitChange],
  );

  const handleToolbar = useCallback(
    (item: ToolbarCommand) => {
      if (item.action === 'link') {
        insertLink();
        return;
      }
      if (item.action === 'code') {
        const editor = editorRef.current;
        if (!editor || disabled) return;
        editor.focus();
        wrapInline(editor, 'code');
        emitChange();
        return;
      }
      if (item.command) {
        const arg =
          item.command === 'formatBlock' && item.arg ? `<${item.arg}>` : item.arg;
        applyCommand(item.command, arg);
      }
    },
    [applyCommand, disabled, emitChange, insertLink],
  );

  const handleInput = useCallback(() => {
    if (disabled) return;
    emitChange();
  }, [disabled, emitChange]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        if (disabled) return;
        e.preventDefault();
        onSubmit?.();
      }
    },
    [disabled, onSubmit],
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      const editor = editorRef.current;
      if (!editor || disabled) return;
      e.preventDefault();
      const clipboard = e.clipboardData;
      const rawHtml = clipboard?.getData('text/html') ?? '';
      const plain = clipboard?.getData('text/plain') ?? '';
      let html: string;
      if (rawHtml) {
        html = sanitizeRichText(rawHtml);
      } else if (plain) {
        html = `<p>${plain.split(/\r?\n/).map(escapeHtml).join('<br>')}</p>`;
      } else {
        return;
      }
      if (!html) return;
      let ok = runNativeCommand('insertHTML', html);
      if (!ok) insertHtmlAtSelection(editor, html);
      emitChange();
    },
    [disabled, emitChange],
  );

  const showFooter = !!submitHint || typeof maxLength === 'number';

  return (
    <div
      data-slot="rich-text-editor"
      data-disabled={disabled ? '' : undefined}
      className={cn('flex w-full flex-col gap-1.5', className)}
    >
      <div
        className={cn(
          'w-full overflow-hidden rounded-lg border border-input bg-md-surface-container-high/60 text-foreground transition-[color,box-shadow,background-color] duration-150 ease-[var(--ease-standard)]',
          'focus-within:border-md-primary focus-within:ring-2 focus-within:ring-md-primary/40 focus-within:bg-md-surface-container-high',
          disabled && 'cursor-not-allowed opacity-50',
        )}
      >
        {/* Toolbar */}
        <div
          role="toolbar"
          aria-label={ariaLabel ?? t('richText.editorLabel')}
          className="flex flex-wrap items-center gap-0.5 border-b border-md-outline-variant/50 bg-md-surface-container-high/40 px-1.5 py-1"
        >
          {TOOLBAR_COMMANDS.map((item) => {
            const Icon = item.icon;
            const label = t(item.labelKey);
            return (
              <button
                key={item.key}
                type="button"
                title={label}
                aria-label={label}
                disabled={disabled}
                data-command={item.key}
                className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-md-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary disabled:pointer-events-none disabled:opacity-40"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleToolbar(item)}
              >
                <Icon className="size-4" aria-hidden="true" />
              </button>
            );
          })}
        </div>

        {/* Editable surface + placeholder overlay */}
        <div className="relative">
          {isEmpty && placeholder && (
            <div
              aria-hidden="true"
              data-slot="rich-text-placeholder"
              className="pointer-events-none absolute left-3.5 top-2.5 select-none text-sm text-muted-foreground"
            >
              {placeholder}
            </div>
          )}
          <div
            ref={editorRef}
            id={id}
            role="textbox"
            aria-multiline="true"
            aria-label={ariaLabel ?? t('richText.editorLabel')}
            aria-placeholder={placeholder}
            aria-disabled={disabled || undefined}
            data-placeholder={placeholder}
            contentEditable={!disabled}
            suppressContentEditableWarning
            tabIndex={disabled ? -1 : 0}
            spellCheck
            style={{ minHeight }}
            className={cn(
              'w-full break-words px-3.5 py-2.5 text-sm leading-relaxed outline-none',
              '[&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0',
              '[&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5',
              '[&_blockquote]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-md-outline [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-muted-foreground',
              '[&_code]:rounded [&_code]:bg-md-surface-container-high [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em]',
              '[&_pre]:my-1 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-md-surface-container-high [&_pre]:p-2 [&_pre]:font-mono [&_pre]:text-[0.85em]',
              '[&_a]:text-md-primary [&_a]:underline [&_s]:line-through [&_strike]:line-through [&_u]:underline',
            )}
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onBlurCapture={() => {
              // Leaving the field commits canonical HTML (sanitized, links hardened).
              const editor = editorRef.current;
              if (!editor || disabled) return;
              const clean = sanitizeRichText(editor.innerHTML);
              if (clean !== editor.innerHTML) {
                editor.innerHTML = clean;
              }
              if (clean !== currentHtmlRef.current) emitChange();
            }}
            data-focused={focused ? '' : undefined}
          />
        </div>
      </div>

      {showFooter && (
        <div className="flex items-start gap-3 px-0.5 text-xs">
          <div className="min-w-0 flex-1 leading-snug text-muted-foreground">
            {submitHint}
          </div>
          {typeof maxLength === 'number' && (
            <span
              className={cn(
                'shrink-0 tabular-nums font-500',
                overLimit ? 'text-md-error' : 'text-muted-foreground',
              )}
            >
              {plainText.length}/{maxLength}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default RichTextEditor;
