import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { formatTitle } from '@/components/layout/PageTitle';
import { ADMIN_ROUTE_TITLES, PORTAL_ROUTE_TITLES } from '@/lib/page-titles';

// `next/head` needs a mounted page manager; importing PageTitle should stay inert.
vi.mock('next/head', () => ({ default: () => null }));

const ROOT = path.resolve(__dirname, '..');
const PAGES_DIR = path.join(ROOT, 'pages');
const COMPONENTS_DIR = path.join(ROOT, 'components');
const SKIP_DIRS: Record<string, true> = { node_modules: true, out: true, '.next': true, '.git': true };

function walk(dir: string, exts: string[], acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir)) {
    if (SKIP_DIRS[entry]) continue;
    const full = path.join(dir, entry);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walk(full, exts, acc);
    else if (exts.some((ext) => entry.endsWith(ext))) acc.push(full);
  }
  return acc;
}

/** `pages/portal/index.tsx` → `/portal`, `pages/index.tsx` → `/`, `pages/customers/[id].tsx` → `/customers/[id]`. */
function routeFromFile(file: string): string {
  const rel = path.relative(PAGES_DIR, file).replace(/\.tsx$/, '').split(path.sep).join('/');
  if (rel === 'index') return '/';
  return `/${rel.replace(/\/index$/, '')}`;
}

const pageRoutes = walk(PAGES_DIR, ['.tsx'])
  .filter((file) => !path.basename(file).startsWith('_'))
  .map((file) => ({ file, route: routeFromFile(file) }));

describe('formatTitle', () => {
  it('appends the site name to a page title', () => {
    expect(formatTitle('Dashboard')).toBe('Dashboard — Hive Registry');
    expect(formatTitle('Login')).toBe('Login — Hive Registry');
  });

  it('falls back to the bare site name when no title is supplied', () => {
    expect(formatTitle()).toBe('Hive Registry');
    expect(formatTitle(undefined)).toBe('Hive Registry');
    expect(formatTitle('')).toBe('Hive Registry');
    expect(formatTitle('   ')).toBe('Hive Registry');
  });

  it('trims surrounding whitespace before formatting', () => {
    expect(formatTitle('  Login  ')).toBe('Login — Hive Registry');
  });
});

/**
 * `<title>` must receive a single string child. An array child (an array
 * literal, a `.map`/`.filter` result, or a spread) renders differently across
 * React versions and can join/duplicate the page name.
 */
function hasArrayChild(inner: string): boolean {
  const trimmed = inner.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false;
  const expr = trimmed.slice(1, -1).trim();
  return (
    /^\[/.test(expr) ||
    /[?:]\s*\[/.test(expr) ||
    /\.(?:map|flatMap|filter)\s*\(/.test(expr) ||
    /Array\.(?:from|of)\s*\(/.test(expr) ||
    /\.\.\./.test(expr)
  );
}

describe('<title> children', () => {
  it('never passes an array child', () => {
    const TITLE_TAG = /<title\b[^>]*>([\s\S]*?)<\/title>/g;
    const sources = [...walk(PAGES_DIR, ['.tsx']), ...walk(COMPONENTS_DIR, ['.tsx'])];
    const offenders: string[] = [];

    for (const file of sources) {
      const source = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(TITLE_TAG)) {
        if (!hasArrayChild(match[1])) continue;
        const line = source.slice(0, match.index ?? 0).split('\n').length;
        offenders.push(`${path.relative(ROOT, file)}:${line} → ${match[1].trim()}`);
      }
    }

    expect(offenders).toEqual([]);
  });
});

describe('route title coverage', () => {
  it('gives every page a title source (route map, <PageTitle>, or its own <title>)', () => {
    const uncovered: string[] = [];

    for (const { file, route } of pageRoutes) {
      const source = fs.readFileSync(file, 'utf8');
      const rendersOwnTitle = source.includes('<PageTitle') || /<title\b/.test(source);
      const hasRouteTitle = Boolean(ADMIN_ROUTE_TITLES[route] || PORTAL_ROUTE_TITLES[route]);
      if (!rendersOwnTitle && !hasRouteTitle) {
        uncovered.push(`${path.relative(ROOT, file)} (${route})`);
      }
    }

    expect(uncovered).toEqual([]);
  });

  it('covers the hyphenated forgot-password and reset-password pages', () => {
    // These public pages live outside the layouts and must render their own title.
    const recoveryRoutes = pageRoutes.filter(
      ({ route }) => route.includes('forgot-password') || route.includes('reset-password'),
    );
    expect(recoveryRoutes.length).toBeGreaterThan(0);

    for (const { file, route } of recoveryRoutes) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source.includes('<PageTitle'), `${route} should render its own <PageTitle>`).toBe(true);
    }
  });

  it('only maps routes that exist as pages', () => {
    const existing = new Set(pageRoutes.map(({ route }) => route));
    const stale = [...Object.keys(ADMIN_ROUTE_TITLES), ...Object.keys(PORTAL_ROUTE_TITLES)].filter(
      (route) => !existing.has(route),
    );
    expect(stale).toEqual([]);
  });

  it('keeps admin and portal maps disjoint and scoped to their layouts', () => {
    expect(Object.keys(ADMIN_ROUTE_TITLES).filter((route) => route in PORTAL_ROUTE_TITLES)).toEqual([]);
    expect(Object.keys(ADMIN_ROUTE_TITLES).filter((route) => route.startsWith('/portal'))).toEqual([]);
    expect(Object.keys(PORTAL_ROUTE_TITLES).filter((route) => !route.startsWith('/portal/'))).toEqual([]);
  });

  it('maps every entry to an existing nav/portal translation key', () => {
    const messagesDir = path.join(ROOT, 'messages');
    for (const locale of ['en', 'zh']) {
      const messages = JSON.parse(fs.readFileSync(path.join(messagesDir, `${locale}.json`), 'utf8')) as {
        nav: Record<string, string>;
        portal: Record<string, string>;
      };

      const missingAdmin = Object.entries(ADMIN_ROUTE_TITLES)
        .filter(([, key]) => !(key in messages.nav))
        .map(([route, key]) => `${route} → nav.${key}`);
      const missingPortal = Object.entries(PORTAL_ROUTE_TITLES)
        .filter(([, key]) => !(key in messages.portal))
        .map(([route, key]) => `${route} → portal.${key}`);

      expect(missingAdmin, `${locale}: missing admin nav keys`).toEqual([]);
      expect(missingPortal, `${locale}: missing portal keys`).toEqual([]);
    }
  });
});
