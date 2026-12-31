import { apiPath } from '@/lib/openapi-session';

/** Aggregate status levels surfaced by `GET /status`. */
export type PublicStatusLevel = 'operational' | 'degraded' | 'outage';

/** Component ids the status page knows how to render. */
export type PublicComponentId = 'portal' | 'subscription' | 'edge_network' | 'device_management';

export interface PublicStatusComponent {
  id: PublicComponentId;
  status: PublicStatusLevel;
}

/** Sanitized snapshot: only the fields the public page is allowed to show. */
export interface PublicStatusSnapshot {
  status: PublicStatusLevel;
  updated_at: string;
  components: PublicStatusComponent[];
}

/** Fixed display order published by the backend contract. */
export const KNOWN_COMPONENTS: readonly PublicComponentId[] = [
  'portal',
  'subscription',
  'edge_network',
  'device_management',
];

const LEVELS: readonly PublicStatusLevel[] = ['operational', 'degraded', 'outage'];

function isLevel(value: unknown): value is PublicStatusLevel {
  return typeof value === 'string' && (LEVELS as readonly string[]).includes(value);
}

function isComponentId(value: unknown): value is PublicComponentId {
  return typeof value === 'string' && (KNOWN_COMPONENTS as readonly string[]).includes(value);
}

/**
 * Defensively validate the public status payload and strip everything except
 * the allowlisted contract fields. Unknown component ids, malformed rows and
 * any extra server fields are ignored so they can never reach the DOM.
 */
export function parsePublicStatus(raw: unknown): PublicStatusSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!isLevel(obj.status)) return null;
  if (typeof obj.updated_at !== 'string' || obj.updated_at.trim() === '') return null;
  if (!Array.isArray(obj.components)) return null;

  const seen = new Set<PublicComponentId>();
  const components: PublicStatusComponent[] = [];
  for (const entry of obj.components) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    if (!isComponentId(row.id) || !isLevel(row.status) || seen.has(row.id)) continue;
    seen.add(row.id);
    components.push({ id: row.id, status: row.status });
  }

  return { status: obj.status, updated_at: obj.updated_at, components };
}

/** Status for one known component; missing rows render as `unknown`. */
export function componentStatus(
  components: readonly PublicStatusComponent[],
  id: PublicComponentId,
): PublicStatusLevel | 'unknown' {
  return components.find((c) => c.id === id)?.status ?? 'unknown';
}

/**
 * Fetch and validate `GET /status`.
 *
 * Throws plain errors on transport or payload failures — callers must map any
 * failure to a generic user-facing message and never surface the raw error.
 */
export async function fetchPublicStatus(signal?: AbortSignal): Promise<PublicStatusSnapshot> {
  const res = await fetch(apiPath('/status'), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  });
  if (!res.ok) throw new Error('status request failed');
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new Error('status response invalid');
  }
  const snapshot = parsePublicStatus(json);
  if (!snapshot) throw new Error('status response invalid');
  return snapshot;
}
