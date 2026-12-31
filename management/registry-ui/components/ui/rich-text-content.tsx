'use client';

import React, { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { sanitizeRichText } from '@/lib/rich-text';

export interface RichTextContentProps {
  html: string;
  className?: string;
}

const HTML_TAG_RE = /<[a-zA-Z][^>]*>/;

/**
 * Renders stored ticket/reply content. Rich-text HTML is sanitized and styled;
 * legacy plain-text bodies (no markup) stay readable via whitespace-pre-wrap.
 */
export function RichTextContent({ html, className }: RichTextContentProps) {
  const hasHtml = HTML_TAG_RE.test(html ?? '');
  const clean = useMemo(() => {
    if (!hasHtml) return '';
    return sanitizeRichText(html);
  }, [hasHtml, html]);

  if (!hasHtml) {
    return (
      <p
        data-slot="rich-text-content"
        className={cn('break-words whitespace-pre-wrap text-sm leading-relaxed', className)}
      >
        {html}
      </p>
    );
  }

  return (
    <div
      data-slot="rich-text-content"
      className={cn(
        'break-words text-sm leading-relaxed',
        '[&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0',
        '[&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5',
        '[&_blockquote]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-current/40 [&_blockquote]:pl-3 [&_blockquote]:italic',
        '[&_code]:rounded [&_code]:bg-black/10 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em]',
        '[&_pre]:my-1 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-black/10 [&_pre]:p-2 [&_pre]:font-mono [&_pre]:text-[0.85em]',
        '[&_a]:underline [&_a]:underline-offset-2 [&_s]:line-through [&_strike]:line-through [&_u]:underline',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
}

export default RichTextContent;
