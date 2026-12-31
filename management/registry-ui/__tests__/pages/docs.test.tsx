import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { DOCS_CONTENT, DOCS_SCREENSHOT_SIZE } from '@/lib/docs-content';

// `next/head` needs a mounted page manager; stub it so the page's <Head> is inert.
vi.mock('next/head', () => ({ default: () => null }));

// Stateful locale provider so the real LocaleToggle switches the guide between
// Chinese and English (the global setup mock is a fixed `zh`).
// vi.mock factories are hoisted above the module imports, so React is loaded
// dynamically here rather than closing over the top-level binding.
vi.mock('@/lib/locale', async () => {
  const React = await import('react');
  type TestLocale = 'zh' | 'en';
  const Ctx = React.createContext<{ locale: TestLocale; setLocale: (l: TestLocale) => void }>({
    locale: 'zh',
    setLocale: () => {},
  });
  function LocaleProvider({ children }: { children?: ReactNode }) {
    const [locale, setLocale] = React.useState<TestLocale>('zh');
    const value = React.useMemo(() => ({ locale, setLocale }), [locale]);
    return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
  }
  return { LocaleProvider, useLocale: () => React.use(Ctx) };
});

import { LocaleProvider } from '@/lib/locale';
import DocsPage from '@/pages/docs';

const zh = DOCS_CONTENT.zh;
const en = DOCS_CONTENT.en;

function renderDocs() {
  return render(
    <LocaleProvider>
      <DocsPage />
    </LocaleProvider>,
  );
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectStrings(item, out));
  } else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    Object.values(record).forEach((item) => collectStrings(item, out));
  }
  return out;
}

describe('DocsPage', () => {
  it('renders one h1 and exactly the eight guide sections, each reachable from both TOCs', () => {
    const { container } = renderDocs();

    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent(zh.hero.title);

    expect(zh.toc).toHaveLength(8);
    for (const item of zh.toc) {
      const section = container.querySelector<HTMLElement>(`#${item.id}`);
      expect(section).not.toBeNull();
      expect(within(section!).getByRole('heading', { level: 2 })).toHaveTextContent(item.label);
      // Desktop sticky TOC + mobile chips both link to each section.
      expect(container.querySelectorAll(`a[href="#${item.id}"]`).length).toBeGreaterThanOrEqual(2);
    }
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(zh.toc.length);
    expect(screen.getByRole('link', { name: zh.header.skipToContent })).toHaveAttribute(
      'href',
      '#docs-main',
    );
  });

  it('splits the guide into Path A and Path B cards that jump to their sections', () => {
    renderDocs();

    expect(screen.getByText(zh.overview.paths.a.title)).toBeInTheDocument();
    expect(screen.getByText(zh.overview.paths.b.title)).toBeInTheDocument();

    const pathALink = screen.getByRole('link', { name: zh.overview.paths.a.cta });
    expect(pathALink).toHaveAttribute('href', '#subscription');
    const pathBLink = screen.getByRole('link', { name: zh.overview.paths.b.cta });
    expect(pathBLink).toHaveAttribute('href', '#devices');

    // Path badges appear on the overview cards, both TOCs and the tagged FAQ rows.
    expect(screen.getAllByText(zh.paths.aLabel).length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText(zh.paths.bLabel).length).toBeGreaterThanOrEqual(3);

    expect(screen.getByText(zh.overview.flowFork.label)).toBeInTheDocument();
    expect(screen.getByText(zh.overview.flowFork.a)).toBeInTheDocument();
    expect(screen.getByText(zh.overview.flowFork.b)).toBeInTheDocument();

    expect(screen.getAllByText(zh.subscription.title)).toHaveLength(1);
    expect(screen.getAllByText(zh.devices.title)).toHaveLength(1);

    const toc = zh.toc.filter((item) => item.path);
    expect(toc.map((item) => [item.id, item.path])).toEqual([
      ['subscription', 'a'],
      ['devices', 'b'],
    ]);
  });

  it('shows all four screenshots in captioned figures with fixed dimensions', () => {
    const { container } = renderDocs();
    const shots = [
      zh.start.screenshots.login,
      zh.start.screenshots.register,
      zh.devices.screenshot,
      zh.tickets.screenshot,
    ];

    for (const shot of shots) {
      const img = screen.getByAltText(shot.alt);
      expect(img).toHaveAttribute('src', shot.src);
      expect(img).toHaveAttribute('width', String(DOCS_SCREENSHOT_SIZE.width));
      expect(img).toHaveAttribute('height', String(DOCS_SCREENSHOT_SIZE.height));
      const figure = img.closest('figure');
      expect(figure).not.toBeNull();
      expect(within(figure!).getByText(shot.caption)).toBeInTheDocument();
    }
    expect(container.querySelectorAll('figure img')).toHaveLength(shots.length);
    expect(container.querySelectorAll('figure figcaption')).toHaveLength(shots.length);
  });

  it('documents plans, renewal rules, payment notice and both subscription link pairs', () => {
    renderDocs();

    for (const rule of zh.plans.renewalRules) {
      expect(screen.getByText(rule)).toBeInTheDocument();
    }
    expect(screen.getByText(zh.plans.paymentTitle)).toBeInTheDocument();
    expect(screen.getByText(zh.plans.paymentBody)).toBeInTheDocument();
    for (const status of zh.plans.statuses) {
      expect(screen.getAllByText(status.name).length).toBeGreaterThanOrEqual(1);
    }
    for (const direction of zh.subscription.directions) {
      expect(screen.getByText(direction.name)).toBeInTheDocument();
      expect(screen.getByText(direction.clashPath)).toBeInTheDocument();
      expect(screen.getByText(direction.vlessPath)).toBeInTheDocument();
    }
    expect(screen.getByText(zh.subscription.securityTitle)).toBeInTheDocument();
    expect(screen.getByText(zh.subscription.trafficBody)).toBeInTheDocument();
  });

  it('lists Path A client steps, Path B device actions and ticket toolbar items', () => {
    const { container } = renderDocs();

    for (const step of zh.subscription.steps) {
      expect(screen.getAllByText(step.title).length).toBeGreaterThanOrEqual(1);
    }

    const devices = container.querySelector<HTMLElement>('#devices');
    expect(devices).not.toBeNull();
    for (const action of zh.devices.actions) {
      expect(within(devices!).getAllByText(action.title).length).toBeGreaterThanOrEqual(1);
    }
    expect(
      within(devices!).getByRole('img', { name: zh.devices.lifecycleAriaLabel }),
    ).toBeInTheDocument();
    for (const field of zh.devices.fields) {
      expect(within(devices!).getAllByText(field.title).length).toBeGreaterThanOrEqual(1);
    }

    const tickets = container.querySelector<HTMLElement>('#tickets');
    expect(tickets).not.toBeNull();
    for (const item of zh.tickets.toolbar) {
      expect(within(tickets!).getAllByText(item).length).toBeGreaterThanOrEqual(1);
    }
    for (const status of zh.tickets.statuses) {
      expect(within(tickets!).getAllByText(status.name).length).toBeGreaterThanOrEqual(1);
    }
  });

  it('renders the FAQ as native, collapsed details elements and tags path-specific questions', () => {
    const { container } = renderDocs();
    const details = Array.from(container.querySelectorAll('details'));
    expect(details).toHaveLength(zh.faq.items.length);
    expect(details.length).toBeGreaterThanOrEqual(7);

    details.forEach((node, i) => {
      expect(node).not.toHaveAttribute('open');
      const summary = node.querySelector('summary');
      expect(summary).not.toBeNull();
      expect(summary).toHaveTextContent(zh.faq.items[i].question);
      expect(node).toHaveTextContent(zh.faq.items[i].answer);
    });

    const tagged = zh.faq.items.filter((item) => item.path);
    expect(tagged.map((item) => item.path).sort()).toEqual(['a', 'a', 'b', 'b', 'b', 'b']);
    const faq = container.querySelector<HTMLElement>('#faq');
    expect(faq).not.toBeNull();
    expect(within(faq!).getAllByText(zh.paths.aLabel).length).toBeGreaterThanOrEqual(2);
    expect(within(faq!).getAllByText(zh.paths.bLabel).length).toBeGreaterThanOrEqual(4);
  });

  it('keeps every entry customer-facing — no admin console link and no admin copy', () => {
    const { container } = renderDocs();

    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href') ?? '');
    expect(hrefs.filter((h) => h === '/login' || h.startsWith('/login'))).toEqual([]);
    expect(hrefs).toContain('/portal');
    expect(hrefs).toContain('/portal/login');
    expect(hrefs).toContain('/status');
    expect(screen.queryByRole('link', { name: /管理端|Admin/ })).not.toBeInTheDocument();

    const text = container.textContent ?? '';
    expect(text).not.toMatch(/管理端|管理员/);
    expect(text).not.toMatch(/\badmin(?:istrator)?\b/i);
    // No section/document meta copy about being public or requiring no sign-in.
    expect(text).not.toContain('公开文档');
    expect(text).not.toContain('无需登录');
    expect(container.querySelector('#admin')).toBeNull();
  });

  it('switches the whole guide to English and back via the locale toggle', async () => {
    const user = userEvent.setup();
    const { container } = renderDocs();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(zh.hero.title);
    expect(screen.getByText(zh.hero.subtitle)).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'English' }));

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.hero.title);
    expect(screen.queryByText(zh.hero.title)).not.toBeInTheDocument();
    expect(screen.queryByText(zh.hero.subtitle)).not.toBeInTheDocument();
    expect(screen.getByText(en.hero.subtitle)).toBeInTheDocument();

    for (const item of en.toc) {
      const section = container.querySelector<HTMLElement>(`#${item.id}`);
      expect(section).not.toBeNull();
      const heading = within(section!).getByRole('heading', { level: 2 }).textContent ?? '';
      expect(heading.toLowerCase()).toContain(item.label.toLowerCase());
    }
    expect(screen.getByAltText(en.start.screenshots.login.alt)).toBeInTheDocument();
    expect(screen.getByAltText(en.devices.screenshot.alt)).toBeInTheDocument();
    expect(screen.getByText(en.plans.paymentBody)).toBeInTheDocument();
    expect(screen.getByText(en.subscription.directions[1].clashPath)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: en.overview.paths.a.cta })).toHaveAttribute(
      'href',
      '#subscription',
    );
    expect(screen.getByRole('link', { name: en.overview.paths.b.cta })).toHaveAttribute(
      'href',
      '#devices',
    );
    expect(screen.getAllByText(en.paths.aLabel).length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText(en.paths.bLabel).length).toBeGreaterThanOrEqual(3);

    const details = container.querySelectorAll('details');
    expect(details).toHaveLength(en.faq.items.length);
    expect(details[0].querySelector('summary')).toHaveTextContent(en.faq.items[0].question);

    const enText = container.textContent ?? '';
    expect(enText).not.toMatch(/public docs|no sign-in required/i);
    expect(enText).not.toMatch(/\badmin(?:istrator)?\b/i);
    const enHrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href') ?? '');
    expect(enHrefs.filter((h) => h === '/login' || h.startsWith('/login'))).toEqual([]);
    expect(enHrefs).toContain('/status');

    await user.click(screen.getByRole('radio', { name: '中文' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(zh.hero.title);
  });

  it('has complete bilingual copy and matching path tags in the content data', () => {
    expect(zh.hero.title).toBe('Hive 使用指南');
    expect(en.hero.title).toBe('Hive User Guide');
    expect(zh.toc).toHaveLength(8);
    expect(en.toc).toHaveLength(8);
    expect(en.toc.map((t) => t.id)).toEqual(zh.toc.map((t) => t.id));
    expect(en.toc.map((t) => t.path ?? null)).toEqual(zh.toc.map((t) => t.path ?? null));
    expect(zh.faq.items.length).toBeGreaterThanOrEqual(7);
    expect(en.faq.items).toHaveLength(zh.faq.items.length);
    expect(en.faq.items.map((i) => i.path ?? null)).toEqual(zh.faq.items.map((i) => i.path ?? null));
    expect(en.overview.paths.a.href).toBe(zh.overview.paths.a.href);
    expect(en.overview.paths.b.href).toBe(zh.overview.paths.b.href);

    const zhStrings = collectStrings(zh);
    const enStrings = collectStrings(en);
    expect(zhStrings.length).toBeGreaterThan(100);
    expect(enStrings).toHaveLength(zhStrings.length);
    expect(zhStrings.filter((s) => s.trim().length === 0)).toEqual([]);
    expect(enStrings.filter((s) => s.trim().length === 0)).toEqual([]);

    // Translated prose differs everywhere users read it (paths/codes/numbers are
    // intentionally shared and excluded).
    zh.toc.forEach((item, i) => expect(en.toc[i].label).not.toBe(item.label));
    zh.faq.items.forEach((item, i) => {
      expect(en.faq.items[i].question).not.toBe(item.question);
      expect(en.faq.items[i].answer).not.toBe(item.answer);
    });
    expect(en.overview.paths.a.title).not.toBe(zh.overview.paths.a.title);
    expect(en.overview.paths.b.desc).not.toBe(zh.overview.paths.b.desc);
    expect(en.start.screenshots.login.alt).not.toBe(zh.start.screenshots.login.alt);
    expect(en.devices.screenshot.caption).not.toBe(zh.devices.screenshot.caption);
    expect(en.plans.renewalRules[0]).not.toBe(zh.plans.renewalRules[0]);
    expect(en.devices.actions[0].title).not.toBe(zh.devices.actions[0].title);
    expect(en.tickets.statuses[0].name).not.toBe(zh.tickets.statuses[0].name);
    expect(en.subscription.title).not.toBe(zh.subscription.title);
    expect(en.devices.title).not.toBe(zh.devices.title);

    // Admin-facing copy must not exist in either locale's data.
    const joined = `${zhStrings.join(' ')} ${enStrings.join(' ')}`;
    expect(joined).not.toMatch(/管理端|管理员/);
    expect(joined).not.toMatch(/\badmin(?:istrator)?\b/i);
    expect(joined).not.toContain('公开文档');
    expect(joined).not.toContain('无需登录');
    expect(joined).not.toMatch(/public docs|no sign-in required/i);
  });
});
