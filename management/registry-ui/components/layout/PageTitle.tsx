import React from 'react';
import Head from 'next/head';

/** Brand suffix appended to every document title. */
const SITE_NAME = 'Hive Registry';

/**
 * Build the document title: `<page> — Hive Registry`, or the bare site name
 * when a page has no title of its own.
 */
export function formatTitle(title?: string): string {
  const trimmed = title?.trim();
  return trimmed ? `${trimmed} — ${SITE_NAME}` : SITE_NAME;
}

interface PageTitleProps {
  title?: string;
}

/**
 * Renders the document `<title>` through next/head.
 *
 * Layouts render it before `{children}` so a page's own `<PageTitle>` (later in
 * the tree) wins; `_app.tsx` renders a bare fallback before the routed content
 * for the same reason.
 */
export function PageTitle({ title }: PageTitleProps) {
  return (
    <Head>
      <title>{formatTitle(title)}</title>
    </Head>
  );
}
