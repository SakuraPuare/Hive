import React from 'react';
import { AlertTriangle, Info, Lightbulb } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DOCS_SCREENSHOT_SIZE, type DocsScreenshot } from '@/lib/docs-content';

/** Anchor target section with the single h2 for that part of the guide. */
export function DocsSection({
  id,
  number,
  title,
  lead,
  children,
}: {
  id: string;
  number: string;
  title: string;
  lead: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-32 animate-fade-in md:scroll-mt-24">
      <div className="flex items-baseline gap-3">
        <span
          aria-hidden="true"
          className="font-display text-sm font-600 tabular-nums text-md-primary"
        >
          {number}
        </span>
        <h2 className="min-w-0 font-display text-2xl font-600 tracking-tight text-foreground sm:text-3xl">
          {title}
        </h2>
      </div>
      <p className="mt-3 max-w-prose text-base leading-relaxed text-muted-foreground">{lead}</p>
      <div className="mt-6 space-y-6">{children}</div>
    </section>
  );
}

/** Sub-heading inside a section (h3). */
export function DocsSubheading({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <h3
      className={cn(
        'font-display text-lg font-600 tracking-tight text-foreground sm:text-xl',
        className,
      )}
    >
      {children}
    </h3>
  );
}

/** Small pill marking the two usage paths (Path A / Path B). */
export function DocsPathBadge({
  pathKey,
  label,
  className,
}: {
  pathKey: 'a' | 'b';
  label: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-600 leading-4',
        pathKey === 'a'
          ? 'bg-md-primary-container text-md-on-primary-container'
          : 'bg-md-secondary-container text-md-on-secondary-container',
        className,
      )}
    >
      {label}
    </span>
  );
}

/** Inline code chip for URLs, paths and API tokens. */
export function DocsCode({ children }: { children: React.ReactNode }) {
  return (
    <code className="break-all rounded-md bg-md-surface-container-high px-1.5 py-0.5 font-mono text-[0.85em] text-md-on-surface">
      {children}
    </code>
  );
}

/** Ordered how-to steps with numbered M3 badges. */
export function DocsSteps({ steps }: { steps: { title: string; body: string }[] }) {
  return (
    <ol className="space-y-4">
      {steps.map((step, i) => (
        <li key={step.title} className="flex gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-md-primary-container font-display text-xs font-600 tabular-nums text-md-on-primary-container"
          >
            {i + 1}
          </span>
          <div className="min-w-0">
            <p className="text-sm font-600 leading-6 text-foreground sm:text-base">{step.title}</p>
            <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Compact info card used in responsive 1/2/3-column grids. */
export function DocsInfoCard({
  title,
  body,
  className,
}: {
  title: string;
  body: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-2xl border border-md-outline-variant bg-card p-4 sm:p-5',
        className,
      )}
    >
      <p className="font-display text-sm font-600 text-foreground">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
    </div>
  );
}

const CALLOUT_TONES = {
  info: {
    Icon: Info,
    chip: 'bg-md-primary-container text-md-on-primary-container',
    frame: 'border-md-outline-variant bg-md-surface-container-low',
  },
  warning: {
    Icon: AlertTriangle,
    chip: 'bg-md-error-container text-md-on-error-container',
    frame: 'border-md-error/40 bg-md-surface-container-low',
  },
  tip: {
    Icon: Lightbulb,
    chip: 'bg-md-tertiary-container text-md-on-tertiary-container',
    frame: 'border-md-outline-variant bg-md-surface-container-low',
  },
} as const;

/** Highlighted note block (info / warning / tip) using M3 container roles. */
export function DocsCallout({
  tone = 'info',
  title,
  children,
}: {
  tone?: keyof typeof CALLOUT_TONES;
  title: string;
  children: React.ReactNode;
}) {
  const { Icon, chip, frame } = CALLOUT_TONES[tone];
  return (
    <div className={cn('flex gap-3 rounded-2xl border p-4 sm:p-5', frame)}>
      <span
        aria-hidden="true"
        className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', chip)}
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="font-display text-sm font-600 text-foreground">{title}</p>
        <div className="mt-1 text-sm leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}

/** Screenshot inside a captioned figure; fixed intrinsic size avoids CLS. */
export function DocsFigure({
  shot,
  className,
}: {
  shot: DocsScreenshot;
  className?: string;
}) {
  return (
    <figure
      className={cn(
        'min-w-0 overflow-hidden rounded-2xl border border-md-outline-variant bg-md-surface-container-low p-2 elevation-1 sm:p-3',
        className,
      )}
    >
      <img
        src={shot.src}
        alt={shot.alt}
        width={DOCS_SCREENSHOT_SIZE.width}
        height={DOCS_SCREENSHOT_SIZE.height}
        loading="lazy"
        decoding="async"
        className="h-auto w-full rounded-xl border border-md-outline-variant bg-md-surface"
      />
      <figcaption className="px-1.5 pb-1 pt-2.5 text-xs leading-relaxed text-muted-foreground sm:px-2 sm:pb-1 sm:pt-3 sm:text-sm">
        {shot.caption}
      </figcaption>
    </figure>
  );
}

/** Horizontally scrollable wrapper for wide tables (no page-level overflow). */
export function DocsTableWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <table className="w-full min-w-[560px] border-collapse text-left text-sm">{children}</table>
    </div>
  );
}
