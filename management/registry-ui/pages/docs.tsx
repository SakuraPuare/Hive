import React from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { ArrowRight, Check, Hexagon, LogIn } from 'lucide-react';
import { useLocale } from '@/lib/locale';
import { DOCS_CONTENT } from '@/lib/docs-content';
import { LocaleToggle } from '@/components/layout/LocaleToggle';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { ThemeColorPicker } from '@/components/layout/ThemeColorPicker';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { HeroNetworkIllustration } from '@/components/docs/DocsIllustrations';
import {
  DocsAccountSection,
  DocsAdminSection,
  DocsDevicesSection,
  DocsFaqSection,
  DocsOverviewSection,
  DocsPlansSection,
  DocsStartSection,
  DocsSubscriptionSection,
  DocsTicketsSection,
} from '@/components/docs/DocsSections';

/**
 * Public, unauthenticated user guide (`/docs`).
 *
 * Fully static: it renders from `lib/docs-content` and never calls an API,
 * reads a session cookie, or touches customer state. It owns its header and
 * footer (registered in `_app.tsx` `NO_LAYOUT_PATHS`) so it can be reached
 * without signing in, while still sharing the theme/locale providers.
 */
export default function DocsPage() {
  const { locale } = useLocale();
  const t = DOCS_CONTENT[locale];

  return (
    <>
      <Head>
        <title>{t.meta.title}</title>
        <meta name="description" content={t.meta.description} />
        <meta property="og:title" content={t.meta.title} />
        <meta property="og:description" content={t.meta.description} />
        <meta property="og:type" content="article" />
        <meta name="twitter:card" content="summary" />
        <style>{`@media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }`}</style>
      </Head>

      <div className="min-h-screen bg-background text-foreground">
        <a
          href="#docs-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-md-primary focus:px-4 focus:py-2 focus:text-sm focus:font-500 focus:text-md-on-primary focus:elevation-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
        >
          {t.header.skipToContent}
        </a>

        {/* ── Sticky header ─────────────────────────────────────────── */}
        <header className="sticky top-0 z-50 border-b border-md-outline-variant bg-md-surface/85 backdrop-blur-xl">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-2 px-4 py-2.5 md:flex-nowrap md:gap-x-3 md:px-6">
            <Link
              href="/portal"
              className="state-layer flex shrink-0 items-center gap-2 rounded-full py-1 pl-1 pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2 focus-visible:ring-offset-md-surface"
            >
              <span className="elevation-1 flex size-8 items-center justify-center rounded-xl bg-md-primary text-md-on-primary">
                <Hexagon className="size-4" aria-hidden="true" />
              </span>
              <span className="font-display text-base font-600 tracking-tight text-foreground">
                {t.brand}
              </span>
            </Link>
            <span className="hidden h-5 w-px bg-md-outline-variant sm:block" aria-hidden="true" />
            <span className="min-w-0 truncate text-sm font-500 text-md-on-surface-variant">
              {t.header.pageName}
            </span>

            <div className="ml-auto flex items-center gap-0.5">
              <LocaleToggle groupLabel={t.header.language} />
              <ThemeColorPicker />
              <ThemeToggle />
            </div>

            <div className="flex w-full items-center gap-2 md:w-auto">
              <Link
                href="/portal/login"
                className={cn(
                  buttonVariants({ variant: 'default', size: 'sm' }),
                  'flex-1 rounded-full md:flex-none',
                )}
              >
                <LogIn className="size-4" aria-hidden="true" />
                {t.header.customerLogin}
              </Link>
              <Link
                href="/login"
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'flex-1 rounded-full md:flex-none',
                )}
              >
                {t.header.adminLogin}
              </Link>
            </div>
          </div>
        </header>

        <main id="docs-main">
          {/* ── Hero ─────────────────────────────────────────────────── */}
          <section className="relative overflow-hidden border-b border-md-outline-variant bg-md-surface-container-low">
            <div className="mx-auto grid max-w-7xl items-center gap-8 px-4 py-10 md:px-6 md:py-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-10 lg:py-16">
              <div className="min-w-0">
                <p className="inline-flex items-center gap-1.5 rounded-full bg-md-secondary-container px-3 py-1 text-xs font-500 text-md-on-secondary-container">
                  <span className="size-1.5 rounded-full bg-md-primary" aria-hidden="true" />
                  {t.hero.badge}
                </p>
                <h1 className="mt-4 font-display text-3xl font-700 tracking-tight text-foreground sm:text-4xl lg:text-5xl">
                  {t.hero.title}
                </h1>
                <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                  {t.hero.subtitle}
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Button asChild size="lg" className="rounded-full">
                    <Link href="/portal">
                      {t.hero.portalCta}
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="lg" className="rounded-full">
                    <Link href="/login">{t.hero.adminCta}</Link>
                  </Button>
                </div>
                <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-md-on-surface-variant">
                  {t.hero.highlights.map((item) => (
                    <li key={item} className="flex items-center gap-1.5">
                      <Check className="size-4 shrink-0 text-md-primary" aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="relative min-w-0">
                <HeroNetworkIllustration
                  label={t.hero.illustrationAlt}
                  className="mx-auto max-w-[440px] text-md-primary"
                />
              </div>
            </div>
          </section>

          {/* ── Mobile TOC chips ─────────────────────────────────────── */}
          <nav aria-label={t.header.tocLabel} className="xl:hidden">
            <div className="mx-auto max-w-7xl px-4 pt-5 md:px-6">
              <p className="text-xs font-600 uppercase tracking-wide text-muted-foreground">
                {t.header.tocLabel}
              </p>
              <div className="-mx-4 mt-2 flex snap-x gap-2 overflow-x-auto px-4 pb-2 md:-mx-6 md:px-6">
                {t.toc.map((item, i) => (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className="snap-start whitespace-nowrap rounded-full border border-md-outline-variant bg-md-surface-container-low px-3 py-1.5 text-xs font-500 text-md-on-surface-variant transition-colors hover:border-md-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary"
                  >
                    <span className="mr-1 tabular-nums text-muted-foreground">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    {item.label}
                  </a>
                ))}
              </div>
            </div>
          </nav>

          {/* ── Two-column body: sticky TOC + sections ───────────────── */}
          <div className="mx-auto max-w-7xl px-4 pb-20 pt-6 md:px-6 xl:pt-10">
            <div className="grid gap-10 xl:grid-cols-[220px_minmax(0,1fr)] xl:gap-12">
              <aside className="hidden xl:block">
                <nav
                  aria-label={t.header.tocLabel}
                  className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pr-2"
                >
                  <p className="text-xs font-600 uppercase tracking-wide text-muted-foreground">
                    {t.header.tocLabel}
                  </p>
                  <ol className="mt-3 space-y-0.5 border-l border-md-outline-variant">
                    {t.toc.map((item, i) => (
                      <li key={item.id}>
                        <a
                          href={`#${item.id}`}
                          className="block border-l-2 border-transparent py-1.5 pl-3 text-sm leading-snug text-md-on-surface-variant transition-colors hover:border-md-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary"
                        >
                          <span className="mr-1.5 text-xs tabular-nums text-muted-foreground">
                            {String(i + 1).padStart(2, '0')}
                          </span>
                          {item.label}
                        </a>
                      </li>
                    ))}
                  </ol>
                </nav>
              </aside>

              <div className="min-w-0 max-w-4xl space-y-16 sm:space-y-20">
                <DocsOverviewSection c={t} />
                <DocsStartSection c={t} />
                <DocsPlansSection c={t} />
                <DocsSubscriptionSection c={t} />
                <DocsDevicesSection c={t} />
                <DocsTicketsSection c={t} />
                <DocsAccountSection c={t} />
                <DocsFaqSection c={t} />
                <DocsAdminSection c={t} />
              </div>
            </div>
          </div>
        </main>

        {/* ── Footer ───────────────────────────────────────────────── */}
        <footer className="border-t border-md-outline-variant bg-md-surface-container-low">
          <div className="mx-auto max-w-7xl px-4 py-10 md:px-6">
            <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
              <div className="max-w-sm">
                <div className="flex items-center gap-2">
                  <span className="elevation-1 flex size-8 items-center justify-center rounded-xl bg-md-primary text-md-on-primary">
                    <Hexagon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="font-display text-base font-600 tracking-tight text-foreground">
                    {t.brand}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {t.footer.tagline}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">{t.footer.note}</p>
              </div>

              <nav aria-label={t.footer.linksTitle} className="min-w-0">
                <p className="text-xs font-600 uppercase tracking-wide text-muted-foreground">
                  {t.footer.linksTitle}
                </p>
                <ul className="mt-3 space-y-2">
                  {t.footer.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="text-sm text-md-on-surface-variant underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>

            <div className="mt-8 border-t border-md-outline-variant pt-5 text-xs text-muted-foreground">
              <p>{t.footer.copyright}</p>
            </div>
          </div>
        </footer>
      </div>
    </>
  );
}
