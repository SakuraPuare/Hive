import React from 'react';
import type { ReactNode } from 'react';
import { Brand } from '@/components/layout/Brand';
import { cn } from '@/lib/utils';

export interface PublicHeaderProps {
  /** Destination for the brand link (e.g. `/portal`). */
  brandHref: string;
  /** Brand label rendered next to the logo mark. */
  brandLabel: string;
  /** Page name shown after the brand with a divider; enables the two-row mobile layout. */
  pageName?: string;
  /** Right-aligned control cluster (theme/locale toggles). */
  controls?: ReactNode;
  /** Right-aligned action cluster (CTA buttons). */
  actions?: ReactNode;
  className?: string;
  containerClassName?: string;
}

/**
 * Shared site header for public (unauthenticated) pages.
 *
 * Unified sticky M3 surface bar used by `/docs` and the `/portal` landing page.
 * With a `pageName` it keeps the compact two-row mobile layout (brand + controls
 * on the first row, page name + actions full-width on the second) so narrow
 * viewports don't overflow. Without `pageName` it renders a single wrapping row.
 */
export function PublicHeader({
  brandHref,
  brandLabel,
  pageName,
  controls,
  actions,
  className,
  containerClassName,
}: PublicHeaderProps) {
  const headerClass = cn(
    'sticky top-0 z-50 border-b border-md-outline-variant bg-md-surface/85 backdrop-blur-xl',
    className,
  );

  if (!pageName) {
    return (
      <header className={headerClass}>
        <div
          className={cn(
            'mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-2 px-4 py-2.5 md:gap-x-3 md:px-6',
            containerClassName,
          )}
        >
          <Brand href={brandHref} label={brandLabel} size="sm" />
          <div className="ml-auto flex flex-wrap items-center justify-end gap-x-2 gap-y-2">
            {controls ? <div className="flex items-center gap-0.5">{controls}</div> : null}
            {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className={headerClass}>
      <div
        className={cn(
          'mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-2 px-4 py-2.5 md:flex-nowrap md:gap-x-3 md:px-6',
          containerClassName,
        )}
      >
        <Brand href={brandHref} label={brandLabel} size="sm" />
        <span className="hidden h-5 w-px bg-md-outline-variant sm:block" aria-hidden="true" />
        <span className="hidden min-w-0 truncate text-sm font-500 text-md-on-surface-variant sm:inline">
          {pageName}
        </span>

        {controls ? <div className="ml-auto flex items-center gap-0.5">{controls}</div> : null}

        <div className="flex w-full items-center justify-between gap-2 md:w-auto">
          <span className="min-w-0 truncate text-xs font-500 text-md-on-surface-variant sm:hidden">
            {pageName}
          </span>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </div>
      </div>
    </header>
  );
}
