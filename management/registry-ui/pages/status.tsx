import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  HelpCircle,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { PageTitle } from '@/components/layout/PageTitle';
import { PublicHeader } from '@/components/layout/PublicHeader';
import { LocaleToggle } from '@/components/layout/LocaleToggle';
import { ThemeColorPicker } from '@/components/layout/ThemeColorPicker';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useFormat } from '@/lib/format';
import {
  componentStatus,
  fetchPublicStatus,
  type PublicComponentId,
  type PublicStatusSnapshot,
} from '@/lib/public-status';
import { cn } from '@/lib/utils';

type DisplayStatus = 'operational' | 'degraded' | 'outage' | 'unknown';
type Phase = 'loading' | 'ready' | 'error';

const AUTO_REFRESH_MS = 60_000;

const STATUS_ICON: Record<DisplayStatus, LucideIcon> = {
  operational: ShieldCheck,
  degraded: AlertTriangle,
  outage: AlertCircle,
  unknown: HelpCircle,
};

const BADGE_VARIANT: Record<DisplayStatus, 'success' | 'warning' | 'destructive' | 'outline'> = {
  operational: 'success',
  degraded: 'warning',
  outage: 'destructive',
  unknown: 'outline',
};

const BANNER_CLASS: Record<DisplayStatus, string> = {
  operational:
    'border-md-tertiary/30 bg-md-tertiary-container/60 text-md-on-tertiary-container',
  degraded:
    'border-[hsl(43_96%_50%/0.4)] bg-[hsl(43_96%_50%/0.12)] text-[hsl(38_92%_30%)] dark:text-[hsl(43_96%_70%)]',
  outage: 'border-md-error/30 bg-md-error-container text-md-on-error-container',
  unknown: 'border-md-outline-variant bg-md-surface-container text-md-on-surface-variant',
};

const COMPONENT_META: { id: PublicComponentId; titleKey: string; descKey: string }[] = [
  {
    id: 'portal',
    titleKey: 'componentPortalTitle',
    descKey: 'componentPortalDesc',
  },
  {
    id: 'subscription',
    titleKey: 'componentSubscriptionTitle',
    descKey: 'componentSubscriptionDesc',
  },
  {
    id: 'edge_network',
    titleKey: 'componentEdgeNetworkTitle',
    descKey: 'componentEdgeNetworkDesc',
  },
  {
    id: 'device_management',
    titleKey: 'componentDeviceManagementTitle',
    descKey: 'componentDeviceManagementDesc',
  },
];

const OVERALL_LABEL_KEY: Record<DisplayStatus, string> = {
  operational: 'overallOperational',
  degraded: 'overallDegraded',
  outage: 'overallOutage',
  unknown: 'overallUnknown',
};

const COMPONENT_LABEL_KEY: Record<DisplayStatus, string> = {
  operational: 'statusOperational',
  degraded: 'statusDegraded',
  outage: 'statusOutage',
  unknown: 'statusUnknown',
};

/**
 * Public, unauthenticated service health page (`/status`).
 *
 * Standalone (registered in `_app.tsx` `NO_LAYOUT_PATHS`) and read-only: it
 * shows only aggregate availability from `GET /status` and never renders raw
 * errors, counts, hostnames, or internal service names.
 */
export default function StatusPage() {
  const t = useTranslations('status');
  const tPortal = useTranslations('portal');
  const format = useFormat();

  const [snapshot, setSnapshot] = useState<PublicStatusSnapshot | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [refreshing, setRefreshing] = useState(false);

  const mountedRef = useRef(true);
  const requestRef = useRef(0);

  const load = useCallback(async (manual: boolean) => {
    const requestId = ++requestRef.current;
    if (manual) setRefreshing(true);
    try {
      const next = await fetchPublicStatus();
      if (!mountedRef.current || requestId !== requestRef.current) return;
      setSnapshot(next);
      setPhase('ready');
    } catch {
      if (!mountedRef.current || requestId !== requestRef.current) return;
      setSnapshot(null);
      setPhase('error');
    } finally {
      if (mountedRef.current && requestId === requestRef.current && manual) {
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load(false);
    const timer = window.setInterval(() => {
      void load(false);
    }, AUTO_REFRESH_MS);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
    };
  }, [load]);

  const overall: DisplayStatus = phase === 'ready' && snapshot ? snapshot.status : 'unknown';
  const OverallIcon = STATUS_ICON[overall];
  const components = phase === 'ready' && snapshot ? snapshot.components : [];

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <PageTitle title={t('metaTitle')} />

      <a
        href="#status-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-md-primary focus:px-4 focus:py-2 focus:text-sm focus:font-500 focus:text-md-on-primary focus:elevation-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
      >
        {t('skipToContent')}
      </a>

      <PublicHeader
        brandHref="/portal"
        brandLabel={tPortal('brand')}
        pageName={t('heading')}
        controls={
          <>
            <LocaleToggle />
            <ThemeColorPicker />
            <ThemeToggle />
          </>
        }
        actions={
          <>
            <Link
              href="/portal"
              className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'rounded-full')}
            >
              {t('portalLink')}
            </Link>
            <Link
              href="/docs"
              className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'gap-1.5 rounded-full')}
            >
              <BookOpen className="size-4" aria-hidden="true" />
              {t('docsLink')}
            </Link>
          </>
        }
      />

      <main id="status-main" className="flex-1">
        <section className="border-b border-md-outline-variant bg-md-surface-container-low">
          <div className="mx-auto max-w-4xl px-4 py-10 md:px-6 md:py-14">
            <h1 className="font-display text-3xl font-700 tracking-tight text-foreground sm:text-4xl">
              {t('heading')}
            </h1>
          </div>
        </section>

        <div className="mx-auto max-w-4xl px-4 py-8 md:px-6 md:py-10">
          {phase === 'loading' ? (
            <Card>
              <CardContent
                className="flex items-center gap-3 py-2 text-md-on-surface-variant"
                role="status"
                aria-live="polite"
              >
                <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden="true" />
                <span className="text-sm font-500">{t('overallUnknown')}</span>
              </CardContent>
            </Card>
          ) : null}

          {phase === 'error' ? (
            <Card className="border-md-error/30 bg-md-error-container/40">
              <CardContent
                className="flex flex-col gap-4 py-2 sm:flex-row sm:items-center sm:justify-between"
                role="alert"
              >
                <div className="flex items-center gap-3">
                  <AlertCircle className="size-5 shrink-0 text-md-error" aria-hidden="true" />
                  <p className="text-sm text-md-on-surface">{t('loadFailed')}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void load(true)}
                  loading={refreshing}
                  className="rounded-full"
                >
                  {refreshing ? t('refreshing') : t('refresh')}
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {phase === 'ready' && snapshot ? (
            <>
              <Card
                className={cn('overflow-hidden', BANNER_CLASS[overall])}
                aria-live="polite"
                aria-atomic="true"
              >
                <CardContent className="flex flex-col gap-4 py-2 sm:flex-row sm:items-center">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-md-surface/70">
                    <OverallIcon className="size-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-xl font-600 tracking-tight sm:text-2xl">
                      {t(OVERALL_LABEL_KEY[overall])}
                    </p>
                    <p className="mt-1 text-sm leading-relaxed opacity-80">{t('subtitle')}</p>
                  </div>
                </CardContent>
              </Card>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-md-on-surface-variant">
                  <span className="font-500">{t('lastUpdated')}:</span>{' '}
                  {format.dateTime(snapshot.updated_at)}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void load(true)}
                  loading={refreshing}
                  className="rounded-full"
                >
                  {!refreshing ? <RefreshCw className="size-4" aria-hidden="true" /> : null}
                  {refreshing ? t('refreshing') : t('refresh')}
                </Button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{t('autoRefreshNote')}</p>

              <section aria-labelledby="status-components-title" className="mt-8">
                <h2
                  id="status-components-title"
                  className="font-display text-lg font-600 tracking-tight text-foreground"
                >
                  {t('componentsTitle')}
                </h2>
                <Card className="mt-3 py-0">
                  <ul className="divide-y divide-md-outline-variant">
                    {COMPONENT_META.map((meta) => {
                      const status: DisplayStatus = componentStatus(components, meta.id);
                      const Icon = STATUS_ICON[status];
                      return (
                        <li
                          key={meta.id}
                          className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-md-surface-container-high text-md-on-surface-variant">
                              <Icon className="size-5" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-600 text-foreground">{t(meta.titleKey)}</p>
                              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                                {t(meta.descKey)}
                              </p>
                            </div>
                          </div>
                          <Badge variant={BADGE_VARIANT[status]} className="self-start sm:self-center">
                            <Icon aria-hidden="true" />
                            {t(COMPONENT_LABEL_KEY[status])}
                          </Badge>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              </section>

              <p className="mt-8 text-xs leading-relaxed text-muted-foreground">
                {t('statusFootnote')}
              </p>
            </>
          ) : null}
        </div>
      </main>

      <footer className="border-t border-md-outline-variant bg-md-surface-container-low">
        <div className="mx-auto flex max-w-4xl flex-col gap-3 px-4 py-6 text-xs text-muted-foreground md:flex-row md:items-center md:justify-between md:px-6">
          <p>{tPortal('brand')}</p>
          <nav aria-label={t('heading')} className="flex flex-wrap items-center gap-4">
            <Link
              href="/portal"
              className="underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary"
            >
              {t('portalLink')}
            </Link>
            <Link
              href="/docs"
              className="underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary"
            >
              {t('docsLink')}
            </Link>
            <Link
              href="/status"
              aria-current="page"
              className="underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary"
            >
              {t('heading')}
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
