import React from 'react';
import Link from 'next/link';
import { Check, ChevronDown, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { DocsContent } from '@/lib/docs-content';
import {
  DocsCallout,
  DocsCode,
  DocsFigure,
  DocsInfoCard,
  DocsSection,
  DocsSteps,
  DocsSubheading,
  DocsTableWrap,
} from '@/components/docs/DocsPrimitives';
import {
  DeviceLifecycleDiagram,
  FlowDiagram,
  StepDiagram,
} from '@/components/docs/DocsIllustrations';

function CheckList({ items }: { items: string[] }) {
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item} className="flex gap-2.5 text-sm leading-relaxed text-md-on-surface">
          <Check
            className="mt-0.5 size-4 shrink-0 text-md-primary"
            aria-hidden="true"
          />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}

function DiagramFrame({
  minWidth,
  children,
}: {
  minWidth: string;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-md-outline-variant bg-md-surface-container-low p-3 sm:p-5">
      <div style={{ minWidth }}>{children}</div>
    </div>
  );
}

/* ────────────────────────────── 01 Overview ────────────────────────────── */

export function DocsOverviewSection({ c }: { c: DocsContent }) {
  const s = c.overview;
  return (
    <DocsSection id="overview" number={s.number} title={s.title} lead={s.lead}>
      <div className="space-y-3">
        <DocsSubheading>{s.flowTitle}</DocsSubheading>
        <DiagramFrame minWidth="720px">
          <FlowDiagram steps={s.flow} ariaLabel={s.flowAriaLabel} className="text-md-on-surface" />
        </DiagramFrame>
        <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">{s.flowCaption}</p>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {s.flow.map((step, i) => (
            <li
              key={step.title}
              className="min-w-0 rounded-2xl border border-md-outline-variant bg-card p-4"
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="flex size-6 items-center justify-center rounded-full bg-md-secondary-container font-display text-[11px] font-600 tabular-nums text-md-on-secondary-container"
                >
                  {i + 1}
                </span>
                <p className="font-display text-sm font-600 text-foreground">{step.title}</p>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.stepsTitle}</DocsSubheading>
        <ol className="grid gap-3 md:grid-cols-3">
          {s.steps.map((step, i) => (
            <li
              key={step.title}
              className="min-w-0 rounded-2xl border border-md-outline-variant bg-md-surface-container-low p-4 sm:p-5"
            >
              <span
                aria-hidden="true"
                className="flex size-9 items-center justify-center rounded-2xl bg-md-primary font-display text-sm font-700 tabular-nums text-md-on-primary elevation-1"
              >
                {i + 1}
              </span>
              <p className="mt-3 font-display text-base font-600 text-foreground">{step.title}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>

      <DocsCallout tone="info" title={s.noteTitle}>
        {s.note}
      </DocsCallout>
    </DocsSection>
  );
}

/* ─────────────────────────────── 02 Start ──────────────────────────────── */

export function DocsStartSection({ c }: { c: DocsContent }) {
  const s = c.start;
  return (
    <DocsSection id="start" number={s.number} title={s.title} lead={s.lead}>
      <div className="space-y-3">
        <DocsSubheading>{s.stepsTitle}</DocsSubheading>
        <DocsSteps steps={s.steps} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <DocsFigure shot={s.screenshots.login} />
        <DocsFigure shot={s.screenshots.register} />
      </div>

      <div className="rounded-2xl border border-md-outline-variant bg-md-surface-container-low p-4 sm:p-5">
        <DocsSubheading>{s.rulesTitle}</DocsSubheading>
        <div className="mt-3">
          <CheckList items={s.rules} />
        </div>
      </div>
    </DocsSection>
  );
}

/* ─────────────────────────────── 03 Plans ──────────────────────────────── */

export function DocsPlansSection({ c }: { c: DocsContent }) {
  const s = c.plans;
  return (
    <DocsSection id="plans" number={s.number} title={s.title} lead={s.lead}>
      <div className="space-y-3">
        <DocsSubheading>{s.includedTitle}</DocsSubheading>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {s.included.map((item) => (
            <DocsInfoCard key={item.title} title={item.title} body={item.body} />
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.purchaseTitle}</DocsSubheading>
        <DocsSteps steps={s.purchaseSteps} />
      </div>

      <div className="rounded-2xl border border-md-outline-variant bg-md-surface-container-low p-4 sm:p-5">
        <DocsSubheading>{s.renewalTitle}</DocsSubheading>
        <div className="mt-3">
          <CheckList items={s.renewalRules} />
        </div>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.statusTitle}</DocsSubheading>
        <DocsTableWrap>
          <thead>
            <tr className="border-b border-md-outline-variant">
              {s.statusColumns.map((col) => (
                <th
                  key={col}
                  scope="col"
                  className="py-2 pr-4 text-xs font-600 uppercase tracking-wide text-muted-foreground"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.statuses.map((st) => (
              <tr key={st.code} className="border-b border-md-outline-variant last:border-0">
                <td className="py-2.5 pr-4 align-top font-500 text-foreground">{st.name}</td>
                <td className="py-2.5 pr-4 align-top">
                  <DocsCode>{st.code}</DocsCode>
                </td>
                <td className="py-2.5 align-top text-muted-foreground">{st.desc}</td>
              </tr>
            ))}
          </tbody>
        </DocsTableWrap>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.detailTitle}</DocsSubheading>
        <ul className="flex flex-wrap gap-2">
          {s.detailFields.map((field) => (
            <li
              key={field}
              className="rounded-full border border-md-outline-variant bg-md-surface-container-high px-3 py-1 text-xs font-500 text-md-on-surface sm:text-sm"
            >
              {field}
            </li>
          ))}
        </ul>
      </div>

      <DocsCallout tone="warning" title={s.paymentTitle}>
        {s.paymentBody}
      </DocsCallout>
    </DocsSection>
  );
}

/* ──────────────────────────── 04 Subscription ──────────────────────────── */

export function DocsSubscriptionSection({ c }: { c: DocsContent }) {
  const s = c.subscription;
  return (
    <DocsSection id="subscription" number={s.number} title={s.title} lead={s.lead}>
      <div className="space-y-3">
        <DocsSubheading>{s.cardTitle}</DocsSubheading>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {s.cardFields.map((item) => (
            <DocsInfoCard key={item.title} title={item.title} body={item.body} />
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.directionTitle}</DocsSubheading>
        <div className="grid gap-4 md:grid-cols-2">
          {s.directions.map((d) => (
            <div
              key={d.name}
              className="min-w-0 rounded-2xl border border-md-outline-variant bg-card p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-base font-600 text-foreground">{d.name}</p>
                <span className="rounded-full bg-md-secondary-container px-2.5 py-0.5 text-xs font-500 text-md-on-secondary-container">
                  {d.badge}
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d.desc}</p>
              <dl className="mt-4 space-y-2">
                <div className="flex flex-col gap-1 rounded-xl bg-md-surface-container-high px-3 py-2 sm:flex-row sm:items-center sm:gap-3">
                  <dt className="w-14 shrink-0 font-mono text-xs font-600 uppercase tracking-wide text-muted-foreground">
                    Clash
                  </dt>
                  <dd className="min-w-0">
                    <DocsCode>{d.clashPath}</DocsCode>
                  </dd>
                </div>
                <div className="flex flex-col gap-1 rounded-xl bg-md-surface-container-high px-3 py-2 sm:flex-row sm:items-center sm:gap-3">
                  <dt className="w-14 shrink-0 font-mono text-xs font-600 uppercase tracking-wide text-muted-foreground">
                    VLESS
                  </dt>
                  <dd className="min-w-0">
                    <DocsCode>{d.vlessPath}</DocsCode>
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.clientsTitle}</DocsSubheading>
        <div className="grid gap-3 sm:grid-cols-2">
          {s.clients.map((item) => (
            <DocsInfoCard key={item.title} title={item.title} body={item.body} />
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.stepsTitle}</DocsSubheading>
        <DiagramFrame minWidth="460px">
          <StepDiagram steps={s.steps} ariaLabel={s.stepsAriaLabel} className="text-md-on-surface" />
        </DiagramFrame>
        <DocsSteps steps={s.steps} />
      </div>

      <DocsCallout tone="warning" title={s.securityTitle}>
        {s.securityBody}
      </DocsCallout>
      <DocsCallout tone="info" title={s.trafficTitle}>
        {s.trafficBody}
      </DocsCallout>
    </DocsSection>
  );
}

/* ─────────────────────────────── 05 Devices ────────────────────────────── */

export function DocsDevicesSection({ c }: { c: DocsContent }) {
  const s = c.devices;
  return (
    <DocsSection id="devices" number={s.number} title={s.title} lead={s.lead}>
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <div className="min-w-0 space-y-3">
          <DocsSubheading>{s.claimTitle}</DocsSubheading>
          <DocsSteps steps={s.claimSteps} />
          <DocsCallout tone="warning" title={s.onceTitle}>
            {s.onceNote}
          </DocsCallout>
        </div>
        <DocsFigure shot={s.screenshot} />
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.lifecycleTitle}</DocsSubheading>
        <DiagramFrame minWidth="760px">
          <DeviceLifecycleDiagram
            steps={s.lifecycle}
            ariaLabel={s.lifecycleAriaLabel}
            className="text-md-on-surface"
          />
        </DiagramFrame>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.fieldsTitle}</DocsSubheading>
        <DocsTableWrap>
          <thead>
            <tr className="border-b border-md-outline-variant">
              {s.fieldsColumns.map((col) => (
                <th
                  key={col}
                  scope="col"
                  className="py-2 pr-4 text-xs font-600 uppercase tracking-wide text-muted-foreground"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.fields.map((f) => (
              <tr key={f.title} className="border-b border-md-outline-variant last:border-0">
                <th
                  scope="row"
                  className="whitespace-nowrap py-2.5 pr-4 text-left align-top font-500 text-foreground"
                >
                  {f.title}
                </th>
                <td className="py-2.5 align-top text-muted-foreground">{f.body}</td>
              </tr>
            ))}
          </tbody>
        </DocsTableWrap>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.actionsTitle}</DocsSubheading>
        <div className="grid gap-3 sm:grid-cols-2">
          {s.actions.map((action) => (
            <DocsInfoCard key={action.title} title={action.title} body={action.body} />
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <DocsInfoCard title={s.hotspotTitle} body={s.hotspotBody} />
          <DocsInfoCard title={s.servicesTitle} body={s.servicesBody} />
        </div>
      </div>
    </DocsSection>
  );
}

/* ─────────────────────────────── 06 Tickets ────────────────────────────── */

export function DocsTicketsSection({ c }: { c: DocsContent }) {
  const s = c.tickets;
  return (
    <DocsSection id="tickets" number={s.number} title={s.title} lead={s.lead}>
      <DocsFigure shot={s.screenshot} />

      <div className="space-y-3">
        <DocsSubheading>{s.createTitle}</DocsSubheading>
        <DocsSteps steps={s.createSteps} />
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.toolbarTitle}</DocsSubheading>
        <ul className="flex flex-wrap gap-2">
          {s.toolbar.map((item) => (
            <li
              key={item}
              className="rounded-full border border-md-outline-variant bg-md-surface-container-high px-3 py-1 text-xs font-500 text-md-on-surface sm:text-sm"
            >
              {item}
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.shortcutsTitle}</DocsSubheading>
        <div className="grid gap-3 md:grid-cols-3">
          {s.shortcuts.map((item) => (
            <DocsInfoCard key={item.title} title={item.title} body={item.body} />
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <DocsSubheading>{s.statusTitle}</DocsSubheading>
        <DocsTableWrap>
          <thead>
            <tr className="border-b border-md-outline-variant">
              {s.statusColumns.map((col) => (
                <th
                  key={col}
                  scope="col"
                  className="py-2 pr-4 text-xs font-600 uppercase tracking-wide text-muted-foreground"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.statuses.map((st) => (
              <tr key={st.code} className="border-b border-md-outline-variant last:border-0">
                <td className="whitespace-nowrap py-2.5 pr-4 align-top font-500 text-foreground">
                  {st.name}
                </td>
                <td className="py-2.5 pr-4 align-top">
                  <DocsCode>{st.code}</DocsCode>
                </td>
                <td className="py-2.5 align-top text-muted-foreground">{st.desc}</td>
              </tr>
            ))}
          </tbody>
        </DocsTableWrap>
      </div>

      <DocsCallout tone="info" title={s.detailTitle}>
        {s.detailBody}
      </DocsCallout>

      <div className="rounded-2xl border border-md-outline-variant bg-md-surface-container-low p-4 sm:p-5">
        <DocsSubheading>{s.tipsTitle}</DocsSubheading>
        <div className="mt-3">
          <CheckList items={s.tips} />
        </div>
      </div>
    </DocsSection>
  );
}

/* ─────────────────────────────── 07 Account ────────────────────────────── */

export function DocsAccountSection({ c }: { c: DocsContent }) {
  const s = c.account;
  return (
    <DocsSection id="account" number={s.number} title={s.title} lead={s.lead}>
      <div className="space-y-3">
        <DocsSubheading>{s.cardsTitle}</DocsSubheading>
        <div className="grid gap-3 sm:grid-cols-2">
          {s.cards.map((item) => (
            <DocsInfoCard key={item.title} title={item.title} body={item.body} />
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <DocsSubheading>{s.navHintsTitle}</DocsSubheading>
        <div className="grid gap-3 sm:grid-cols-2">
          {s.navHints.map((item) => (
            <DocsInfoCard key={item.title} title={item.title} body={item.body} />
          ))}
        </div>
      </div>
    </DocsSection>
  );
}

/* ───────────────────────────────── 08 FAQ ──────────────────────────────── */

export function DocsFaqSection({ c }: { c: DocsContent }) {
  const s = c.faq;
  return (
    <DocsSection id="faq" number={s.number} title={s.title} lead={s.lead}>
      <div className="divide-y divide-md-outline-variant overflow-hidden rounded-2xl border border-md-outline-variant bg-card">
        {s.items.map((item) => (
          <details key={item.question} className="group px-4 py-3 sm:px-5 sm:py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg text-sm font-600 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card sm:text-base [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">{item.question}</span>
              <ChevronDown
                className="size-5 shrink-0 text-md-on-surface-variant transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">
              {item.answer}
            </p>
          </details>
        ))}
      </div>
    </DocsSection>
  );
}

/* ──────────────────────────────── 09 Admin ─────────────────────────────── */

export function DocsAdminSection({ c }: { c: DocsContent }) {
  const s = c.admin;
  return (
    <DocsSection id="admin" number={s.number} title={s.title} lead={s.lead}>
      <div className="rounded-2xl border border-md-outline-variant bg-md-surface-container-low p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-md-primary text-md-on-primary elevation-1"
          >
            <ShieldAlert className="size-5" />
          </span>
          <p className="font-display text-base font-600 text-foreground">{s.cardTitle}</p>
        </div>
        <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted-foreground">{s.cardBody}</p>

        <div className="mt-5 space-y-2">
          <p className="text-xs font-600 uppercase tracking-wide text-muted-foreground">
            {s.menuTitle}
          </p>
          <ul className="flex flex-wrap gap-2">
            {s.menu.map((item) => (
              <li
                key={item}
                className="rounded-full border border-md-outline-variant bg-md-surface-container-high px-3 py-1 text-xs font-500 text-md-on-surface sm:text-sm"
              >
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-5">
          <Button asChild className="rounded-full">
            <Link href="/login">{s.cta}</Link>
          </Button>
        </div>
      </div>

      <DocsCallout tone="info" title={s.noteTitle}>
        {s.note}
      </DocsCallout>
    </DocsSection>
  );
}
