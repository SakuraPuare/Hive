import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AdminService } from '@/src/generated/client';
import type { model_Node, model_SubscriptionGroup, handler_NodeUpdateRequest, handler_SubscriptionListItem } from '@/src/generated/client';
import { sessionApi } from '@/lib/openapi-session';
import { getErrorMessage } from '@/lib/i18n';
import { useCurrentUser } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageContainer } from '@/components/ui/page-container';
import { PageHeader } from '@/components/ui/page-header';
import {
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell,
} from '@/components/ui/table';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Popover, PopoverContent, PopoverTrigger,
} from '@/components/ui/popover';
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from '@/components/ui/command';
import {
  Tooltip, TooltipContent, TooltipTrigger,
} from '@/components/ui/tooltip';
import { useToast } from '@/components/ui/toast';
import { RefreshCw, Waypoints, ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { LocationCombobox } from '@/components/ui/location-combobox';
import { Collapsible } from 'radix-ui';
import { countryCodeOptions, countryDisplay, effectiveCountry } from '@/lib/locations';

// ── Constants ──────────────────────────────────────────────────────────────

const DIRECTIONS = ['auto', 'domestic', 'overseas', 'global', 'direct'] as const;
const UPSTREAM_MODES = ['auto', 'manual'] as const;

type GatewayField =
  | 'gateway_enabled'
  | 'gateway_direction'
  | 'gateway_upstream_mode'
  | 'gateway_upstream_nodes'
  | 'bound_subscription_id'
  | 'bound_admin_group_id'
  | 'country_override';

type GatewayPatch = Partial<Pick<model_Node, GatewayField>>;

// 全局订阅列表项（后端 GET /admin/subscriptions 返回，含客户邮箱与套餐名）。
type SubItem = handler_SubscriptionListItem;

// ── Multi-select for manual upstream nodes ───────────────────────────────────
// Maintains local draft state; flushes to onPatch with a 300ms debounce to
// prevent a burst of concurrent PATCHes when the user toggles multiple items.

function UpstreamMultiSelect({
  candidates, selected, onChange, disabled, placeholder, emptyLabel,
  searchableLabel, searchPlaceholder, hint, selectedLabel, notSelectedLabel, ariaLabel,
}: {
  candidates: model_Node[];
  selected: string[];
  onChange: (macs: string[]) => void;
  disabled?: boolean;
  placeholder: string;
  ariaLabel: string;
  emptyLabel: string;
  searchableLabel: (n: model_Node) => string;
  searchPlaceholder: string;
  hint: string;
  selectedLabel: string;
  notSelectedLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // Local draft: checkbox clicks update this immediately; onChange is flushed
  // after a 300ms debounce so rapid multi-select produces a single PATCH.
  const [draft, setDraft] = useState<string[]>(selected);
  const draftSet = useMemo(() => new Set(draft), [draft]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintId = useId();
  const listboxId = useId();

  // Sync draft when external `selected` changes (e.g. after a server revert).
  const prevSelectedRef = useRef(selected);
  useEffect(() => {
    if (prevSelectedRef.current !== selected) {
      prevSelectedRef.current = selected;
      setDraft(selected);
    }
  }, [selected]);

  function toggle(mac: string) {
    const next = draftSet.has(mac) ? draft.filter((m) => m !== mac) : [...draft, mac];
    setDraft(next);
    // Debounce flush: cancel any pending timer and schedule a new one (side effects outside updater).
    if (debounceRef.current != null) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => { onChange(next); }, 300);
  }

  // Flush immediately when the popover closes to avoid dangling timers.
  function handleOpenChange(next: boolean) {
    if (!next && debounceRef.current != null) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
      onChange(draft);
    }
    setOpen(next);
  }

  const label =
    draft.length === 0
      ? placeholder
      : candidates.reduce<string[]>((acc, n) => {
          if (draftSet.has(n.mac ?? '')) acc.push(n.hostname || n.note || n.mac || '');
          return acc;
        }, []).join(', ');

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? listboxId : undefined}
          aria-describedby={hintId}
          disabled={disabled}
          className="w-full max-w-[240px] justify-between rounded-lg border-border bg-card font-normal
            text-sm text-foreground hover:bg-md-surface-container-high
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2
            disabled:pointer-events-none disabled:opacity-40"
        >
          <span className="truncate">{label}</span>
          <ChevronDown aria-hidden="true" className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <span id={hintId} className="sr-only">{hint}</span>
      <PopoverContent
        id={listboxId}
        aria-label={ariaLabel}
        className="w-[260px] rounded-xl border border-border bg-popover p-0 elevation-2 animate-scale-in"
        align="start"
      >
        <Command>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={searchPlaceholder}
            clearable
            clearLabel={emptyLabel}
          />
          <CommandList className="max-h-64">
            <CommandEmpty>{emptyLabel}</CommandEmpty>
            <CommandGroup>
              {candidates.map((n) => {
                const mac = n.mac ?? '';
                const checked = draftSet.has(mac);
                return (
                  <CommandItem
                    key={mac}
                    value={`${searchableLabel(n)} ${mac}`}
                    onSelect={() => toggle(mac)}
                  >
                    <Checkbox
                      checked={checked}
                      aria-hidden="true"
                      tabIndex={-1}
                      className="pointer-events-none rounded border-md-outline
                        data-[state=checked]:bg-md-primary data-[state=checked]:border-md-primary"
                    />
                    <span className="truncate">{searchableLabel(n)}</span>
                    <span className="sr-only">{checked ? selectedLabel : notSelectedLabel}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// ── Collapsible intro card ────────────────────────────────────────────────────

const INTRO_STORAGE_KEY = 'gateway-intro-collapsed';

function IntroCard({ t }: { t: ReturnType<typeof useTranslations> }) {
  const [open, setOpen] = useState(true);

  // Sync from localStorage after hydration to avoid server/client mismatch.
  useEffect(() => {
    const stored = localStorage.getItem(INTRO_STORAGE_KEY);
    if (stored === 'true') setOpen(false);
  }, []);

  function handleOpenChange(v: boolean) {
    setOpen(v);
    try { localStorage.setItem(INTRO_STORAGE_KEY, String(!v)); } catch { /* ignore */ }
  }

  return (
    <Collapsible.Root open={open} onOpenChange={handleOpenChange}>
      <Card className="rounded-xl border border-border bg-card animate-slide-up" style={{ animationDelay: '40ms' }}>
        <CardHeader className="pb-2 pt-5 px-5">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="font-display text-base font-600 text-foreground">
              {t('introTitle')}
            </CardTitle>
            <Collapsible.Trigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={open ? t('collapseIntro') : t('expandIntro')}
                className="shrink-0 text-muted-foreground"
              >
                <ChevronDown
                  aria-hidden="true"
                  className={`h-4 w-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
                />
              </Button>
            </Collapsible.Trigger>
          </div>
        </CardHeader>
        <Collapsible.Content>
          <CardContent className="space-y-2 px-5 pb-5 text-sm text-muted-foreground leading-relaxed">
            <p>{t('introWhat')}</p>
            <p>{t('introDirection')}</p>
            <p>{t('introPanel')}</p>
          </CardContent>
        </Collapsible.Content>
      </Card>
    </Collapsible.Root>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function GatewayPage() {
  const t = useTranslations('gateway');
  const tCommon = useTranslations('common');
  const tNav = useTranslations('nav');
  const toast = useToast();
  const { user } = useCurrentUser();
  const canWrite = !!user?.can('node:write');

  const [nodes, setNodes] = useState<model_Node[]>([]);
  const [subs, setSubs] = useState<SubItem[]>([]);
  const [groups, setGroups] = useState<model_SubscriptionGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // P1 fix: Set instead of scalar so concurrent row saves are tracked independently.
  const [savingMacs, setSavingMacs] = useState<Set<string>>(new Set());

  // nodesRef: always current; used inside patchField to avoid stale closure
  // without listing `nodes` in patchField's deps (which would recreate it on
  // every optimistic update and risk capturing the wrong pre-save snapshot).
  const nodesRef = useRef<model_Node[]>([]);
  useEffect(() => { nodesRef.current = nodes; }, [nodes]);

  const loadNodes = useCallback(async (isInitial = false) => {
    // Only show the full loading skeleton on the initial fetch; subsequent
    // refreshes keep the existing table visible to avoid a jarring blank-redraw.
    if (isInitial) setLoading(true);
    setError('');
    try {
      setNodes(await sessionApi(AdminService.nodesList({})) ?? []);
    } catch (e: unknown) {
      setError(getErrorMessage(e, t('loadFailed')));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { loadNodes(true); }, [loadNodes]);

  // 加载全局订阅列表（供绑定下拉）。失败不阻塞网关表格，仅让绑定列显示空。
  useEffect(() => {
    (async () => {
      try {
        const list = await sessionApi(AdminService.adminListAllSubscriptions({}));
        setSubs(list ?? []);
      } catch {
        setSubs([]);
      }
    })();
  }, []);

  // 管理员订阅 = 订阅分组列表。
  useEffect(() => {
    (async () => {
      try {
        const list = await sessionApi(AdminService.adminListSubscriptionGroups());
        setGroups(list ?? []);
      } catch {
        setGroups([]);
      }
    })();
  }, []);

  const directionLabel = useMemo(
    () => Object.fromEntries(DIRECTIONS.map((d) => [d, t(`direction.${d}`)])),
    [t],
  );
  const modeLabel = useMemo(
    () => Object.fromEntries(UPSTREAM_MODES.map((m) => [m, t(`mode.${m}`)])),
    [t],
  );

  const patchFieldRef = useRef<(mac: string, patch: GatewayPatch, allowUndo?: boolean) => void>(undefined);
  const patchField = useCallback(async (mac: string, patch: GatewayPatch, allowUndo = true) => {
    // Use nodesRef (not the `nodes` closure) so the revert snapshot is always
    // taken from the current list at call time, even if concurrent saves have
    // already applied optimistic updates to `nodes` state.
    const current = nodesRef.current.find((n) => n.mac === mac);
    const revert: GatewayPatch = {};
    if (current && allowUndo) {
      (Object.keys(patch) as GatewayField[]).forEach((k) => {
        (revert as Record<string, unknown>)[k] = current[k];
      });
    }
    // Snapshot the pre-optimistic node for local rollback on error.
    const preOptimistic = current ? { ...current } : undefined;
    // optimistic update
    setNodes((prev) => prev.map((n) => (n.mac === mac ? { ...n, ...patch } : n)));
    setSavingMacs((prev) => new Set([...prev, mac]));
    try {
      await sessionApi(
        AdminService.nodeUpdate({ mac, requestBody: patch as handler_NodeUpdateRequest }),
      );
      toast.success(
        t('saved'),
        allowUndo
          ? { action: { label: tCommon('undo'), onClick: () => patchFieldRef.current?.(mac, revert, false) } }
          : undefined,
      );
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, t('saveFailed')));
      // Revert optimistic update locally — no full reload so the table stays
      // visible. If the server state diverged in a more complex way the user
      // can press Refresh explicitly.
      if (preOptimistic) {
        setNodes((prev) => prev.map((n) => (n.mac === mac ? preOptimistic : n)));
      }
    } finally {
      setSavingMacs((prev) => { const s = new Set(prev); s.delete(mac); return s; });
    }
  }, [t, tCommon, toast]);
  useEffect(() => { patchFieldRef.current = patchField; }, [patchField]);

  const changeAdminGroup = useCallback(async (mac: string, groupID: number | null) => {
    const current = nodesRef.current.find((n) => n.mac === mac);
    if (!current) return;
    const pre = { ...current };
    setNodes((prev) => prev.map((n) => (n.mac === mac
      ? { ...n, bound_admin_group_id: groupID ?? undefined, bound_subscription_id: groupID != null ? undefined : n.bound_subscription_id }
      : n)));
    setSavingMacs((prev) => new Set([...prev, mac]));
    try {
      if (groupID != null) {
        await sessionApi(AdminService.bindMyDeviceAdminSubscription({
          mac,
          requestBody: { group_id: groupID },
        }));
      } else {
        await sessionApi(AdminService.unbindMyDeviceAdminSubscription({ mac }));
      }
      toast.success(t('saved'));
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, t('saveFailed')));
      setNodes((prev) => prev.map((n) => (n.mac === mac ? pre : n)));
    } finally {
      setSavingMacs((prev) => { const s = new Set(prev); s.delete(mac); return s; });
    }
  }, [t, toast]);

  return (
    <PageContainer>
      <PageHeader
        icon={<Waypoints />}
        title={tNav('gateway')}
        description={t('subtitle')}
        actions={
          <Button
            variant="outline"
            size="icon-xl"
            onClick={() => loadNodes()}
            loading={loading}
            aria-label={tCommon('refresh')}
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
          </Button>
        }
      />

      <IntroCard t={t} />

      {/* Error banner — persistent status, announced + retry affordance */}
      {error && (
        <div
          role="alert"
          aria-live="assertive"
          aria-atomic="true"
          className="flex flex-wrap items-center gap-3 rounded-xl bg-md-error-container px-4 py-3 text-sm
            text-md-on-error-container animate-slide-up"
        >
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-md-error" />
          <span className="flex-1">{error}</span>
          <Button
            variant="link"
            size="sm"
            onClick={() => loadNodes()}
            className="h-auto p-0 text-md-on-error-container underline"
          >
            {tCommon('retry')}
          </Button>
        </div>
      )}

      {/* Read-only notice */}
      {!canWrite && !loading && (
        <div className="rounded-xl bg-md-surface-container-high px-4 py-3 text-sm
          text-muted-foreground animate-slide-up">
          {t('readOnly')}
        </div>
      )}

      <div className="animate-slide-up" style={{ animationDelay: '80ms' }}>
        <GatewayTable
          nodes={nodes}
          subs={subs}
          groups={groups}
          loading={loading}
          canWrite={canWrite}
          savingMacs={savingMacs}
          directionLabel={directionLabel}
          modeLabel={modeLabel}
          onPatch={patchField}
          onChangeAdminGroup={changeAdminGroup}
          t={t}
          tCommon={tCommon}
        />
      </div>
    </PageContainer>
  );
}

// ── Table ────────────────────────────────────────────────────────────────────

function GatewayTable({
  nodes, subs, groups, loading, canWrite, savingMacs, directionLabel, modeLabel, onPatch, onChangeAdminGroup, t, tCommon,
}: {
  nodes: model_Node[];
  subs: SubItem[];
  groups: model_SubscriptionGroup[];
  loading: boolean;
  canWrite: boolean;
  savingMacs: Set<string>;
  directionLabel: Record<string, string>;
  modeLabel: Record<string, string>;
  onPatch: (mac: string, patch: GatewayPatch) => void;
  onChangeAdminGroup: (mac: string, groupID: number | null) => void;
  t: ReturnType<typeof useTranslations>;
  tCommon: ReturnType<typeof useTranslations>;
}) {
  const locale = useLocale();
  const countryOptions = countryCodeOptions(locale);
  if (loading) {
    return (
      <div
        aria-busy="true"
        className="flex flex-col items-center justify-center gap-4 rounded-xl border border-border
          bg-card py-16 text-muted-foreground"
      >
        {/* M3 circular progress — CSS-only indeterminate spinner */}
        <div
          className="h-10 w-10 rounded-full border-[3px] border-md-surface-container-highest
            border-t-md-primary animate-spin"
          role="progressbar"
          aria-label={tCommon('loading')}
        />
        <p aria-live="polite" className="text-sm text-muted-foreground">{tCommon('loading')}</p>
      </div>
    );
  }

  if (nodes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border
        bg-card py-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-md-surface-container-high">
          <Waypoints aria-hidden="true" className="h-6 w-6 text-muted-foreground" />
        </div>
        <p className="text-sm font-500 text-foreground">{t('noNodes')}</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card" aria-busy={savingMacs.size > 0}>
      <Table aria-label={t('tableLabel')}>
        <TableHeader>
          <TableRow className="bg-md-surface-container-high hover:bg-md-surface-container-high border-b border-border">
            <TableHead scope="col" className="text-xs font-500 uppercase tracking-wide text-muted-foreground py-3">
              {t('colHostname')}
            </TableHead>
            <TableHead scope="col" className="text-xs font-500 uppercase tracking-wide text-muted-foreground py-3">
              {t('colLocation')}
            </TableHead>
            <TableHead scope="col" className="text-xs font-500 uppercase tracking-wide text-muted-foreground py-3">
              {t('colEnabled')}
            </TableHead>
            <TableHead scope="col" className="text-xs font-500 uppercase tracking-wide text-muted-foreground py-3">
              {t('colDirection')}
            </TableHead>
            <TableHead scope="col" className="text-xs font-500 uppercase tracking-wide text-muted-foreground py-3">
              {t('colMode')}
            </TableHead>
            <TableHead scope="col" className="text-xs font-500 uppercase tracking-wide text-muted-foreground py-3">
              {t('colUpstreams')}
            </TableHead>
            <TableHead scope="col" className="text-xs font-500 uppercase tracking-wide text-muted-foreground py-3">
              {t('colBoundSub')}
            </TableHead>
            <TableHead scope="col" className="text-xs font-500 uppercase tracking-wide text-muted-foreground py-3">
              {t('colAdminSub')}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {nodes.map((n, i) => {
            const mac = n.mac ?? '';
            const enabled = !!n.gateway_enabled;
            const direction = n.gateway_direction || 'domestic';
            const mode = n.gateway_upstream_mode || 'auto';
            const selectedUpstreams = (n.gateway_upstream_nodes ?? '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            // Match resolveGatewayDirection: a valid operator override wins;
            // CN or an unknown country defaults to a domestic gateway.
            const country = effectiveCountry(n);
            const storedDirection = direction.trim().toLowerCase();
            const resolvedDirection = storedDirection === 'auto'
              ? (country && country !== 'CN' ? 'overseas' : 'domestic')
              : storedDirection === 'domestic' || storedDirection === 'overseas'
                || storedDirection === 'global' || storedDirection === 'direct'
                ? storedDirection
                : 'domestic';
            // global/direct use the opposite of the node's own exit direction.
            const ownDirection = n.exit_direction?.trim().toLowerCase() === 'domestic'
              ? 'domestic' : 'overseas';
            const required = resolvedDirection === 'overseas'
              ? 'domestic'
              : resolvedDirection === 'domestic'
                ? 'overseas'
                : (ownDirection === 'domestic' ? 'overseas' : 'domestic');
            const candidates = nodes.filter((c) => {
              if (!c.mac || c.mac === mac) return false;
              return (c.exit_direction?.trim().toLowerCase() === 'domestic'
                ? 'domestic' : 'overseas') === required;
            });
            const isSaving = savingMacs.has(mac);
            const rowDisabled = !canWrite || isSaving;
            // P2 fix: only show "enable gateway first" tooltip when the row is
            // NOT mid-save; during a save the opacity-50 already signals busy.
            const lockedByGateway = rowDisabled || !enabled;
            const showEnableFirstHint = !isSaving && !enabled && canWrite;

            return (
              <TableRow
                key={mac}
                className={`hover-state border-b border-border last:border-b-0 transition-opacity
                  animate-slide-up ${isSaving ? 'opacity-50' : ''}`}
                style={{ animationDelay: `${i * 30}ms` }}
              >
                {/* Hostname */}
                <TableCell className="py-3">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        enabled ? 'bg-md-tertiary' : 'bg-md-outline'
                      }`}
                    />
                    <span className="font-500 text-sm text-foreground">
                      {n.hostname || n.note || '—'}
                    </span>
                  </div>
                </TableCell>

                {/* Location: 心跳上报的国家，可手工指定覆盖（auto 分流据此判定） */}
                <TableCell className="py-3">
                  <div className="flex flex-col gap-1">
                    <LocationCombobox
                      size="sm"
                      aria-label={t('countryLabel')}
                      options={[{ value: '', label: `${t('countryAuto')}（${countryDisplay(n.country, locale) || '—'}）` }, ...countryOptions]}
                      value={n.country_override || ''}
                      onChange={(v) => onPatch(mac, { country_override: v })}
                      disabled={savingMacs.has(mac)}
                      searchPlaceholder={t('countrySearchPlaceholder')}
                      emptyText={t('countryNoMatch')}
                    />
                    <span className="text-xs text-muted-foreground/70">
                      {`上报 ${countryDisplay(n.country, locale) || '—'}${n.location ? ` · ${n.location}` : ''}`}
                    </span>
                  </div>
                </TableCell>

                {/* Enabled toggle */}
                <TableCell className="py-3">
                  <Switch
                    checked={enabled}
                    disabled={rowDisabled}
                    aria-label={enabled ? t('switchEnabled') : t('switchDisabled')}
                    onLabel={t('switchEnabled')}
                    offLabel={t('switchDisabled')}
                    onCheckedChange={(v) => onPatch(mac, { gateway_enabled: v })}
                  />
                </TableCell>

                {/* Direction */}
                <TableCell className="py-3">
                  <DisabledHint locked={showEnableFirstHint} hint={t('enableFirst')}>
                    <Select
                      value={direction}
                      disabled={lockedByGateway}
                      onValueChange={(v) => onPatch(mac, { gateway_direction: v })}
                    >
                      <SelectTrigger
                        size="sm"
                        className="w-[140px] rounded-lg border-border bg-md-surface-container
                          text-sm focus:ring-2 focus:ring-md-primary focus:ring-offset-1
                          disabled:opacity-40"
                        aria-label={t('colDirection')}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl border-border bg-popover elevation-2 animate-scale-in">
                        {DIRECTIONS.map((d) => (
                          <SelectItem
                            key={d}
                            value={d}
                            className="rounded-lg text-sm hover:bg-md-surface-container-high"
                          >
                            {directionLabel[d]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </DisabledHint>
                </TableCell>

                {/* Mode */}
                <TableCell className="py-3">
                  <DisabledHint locked={showEnableFirstHint} hint={t('enableFirst')}>
                    <Select
                      value={mode}
                      disabled={lockedByGateway}
                      onValueChange={(v) => onPatch(mac, { gateway_upstream_mode: v })}
                    >
                      <SelectTrigger
                        size="sm"
                        className="w-[120px] rounded-lg border-border bg-md-surface-container
                          text-sm focus:ring-2 focus:ring-md-primary focus:ring-offset-1
                          disabled:opacity-40"
                        aria-label={t('colMode')}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl border-border bg-popover elevation-2 animate-scale-in">
                        {UPSTREAM_MODES.map((m) => (
                          <SelectItem
                            key={m}
                            value={m}
                            className="rounded-lg text-sm hover:bg-md-surface-container-high"
                          >
                            {modeLabel[m]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </DisabledHint>
                </TableCell>

                {/* Upstreams */}
                <TableCell className="py-3">
                  {mode === 'manual' && enabled ? (
                    <UpstreamMultiSelect
                      candidates={candidates}
                      selected={selectedUpstreams}
                      disabled={rowDisabled}
                      ariaLabel={t('colUpstreams')}
                      placeholder={t('selectUpstreams')}
                      emptyLabel={t('noOtherNodes')}
                      searchableLabel={(c) => c.hostname || c.note || c.mac || '—'}
                      searchPlaceholder={t('searchUpstreams')}
                      hint={t('upstreamHint')}
                      selectedLabel={t('upstreamSelected')}
                      notSelectedLabel={t('upstreamNotSelected')}
                      onChange={(macs) => onPatch(mac, { gateway_upstream_nodes: macs.join(',') })}
                    />
                  ) : (
                    <Badge variant="secondary">{t('autoUpstream')}</Badge>
                  )}
                </TableCell>

                {/* Bound subscription (billing) */}
                <TableCell className="py-3">
                  <BoundSubSelect
                    subs={subs}
                    value={(n as { bound_subscription_id?: number }).bound_subscription_id ?? null}
                    disabled={rowDisabled}
                    ariaLabel={t('colBoundSub')}
                    unboundLabel={t('subUnbound')}
                    searchPlaceholder={t('subSearch')}
                    emptyLabel={t('subNone')}
                    unbindLabel={t('subUnbind')}
                    onChange={(id) =>
                      onPatch(mac, { bound_subscription_id: id, bound_admin_group_id: undefined } as GatewayPatch)
                    }
                  />
                </TableCell>

                {/* Admin subscription (subscription group, unmetered) */}
                <TableCell className="py-3">
                  <AdminGroupSelect
                    groups={groups}
                    value={n.bound_admin_group_id ?? null}
                    disabled={rowDisabled}
                    ariaLabel={t('colAdminSub')}
                    unboundLabel={t('adminGroupUnbound')}
                    searchPlaceholder={t('adminGroupSearch')}
                    emptyLabel={t('adminGroupEmpty')}
                    unbindLabel={t('adminGroupUnbind')}
                    formatLabel={(g) => t('adminGroupOption', { name: g.name || `#${g.id ?? 0}`, count: g.node_count ?? 0 })}
                    onChange={(id) => onChangeAdminGroup(mac, id)}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// Wraps a disabled control in a Tooltip that explains why it is locked.
// When not locked it renders children unchanged (no extra wrapper semantics).
function DisabledHint({
  locked, hint, children,
}: {
  locked: boolean;
  hint: string;
  children: React.ReactNode;
}) {
  if (!locked) return <>{children}</>;
  return (
    <Tooltip>
      {/* span wrapper: disabled triggers don't emit pointer events on their own */}
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-flex rounded-lg focus-visible:outline-none
          focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1">
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

// ── Admin subscription (group) single-select ─────────────────────────────────
// Binds a gateway device to one subscription group (管理员订阅). Unlike the
// customer billing binding this is unmetered and works on any gateway node.

function AdminGroupSelect({
  groups, value, disabled, unboundLabel, searchPlaceholder, emptyLabel, unbindLabel, formatLabel, onChange, ariaLabel,
}: {
  groups: model_SubscriptionGroup[];
  value: number | null;
  disabled?: boolean;
  unboundLabel: string;
  ariaLabel: string;
  searchPlaceholder: string;
  emptyLabel: string;
  unbindLabel: string;
  formatLabel: (g: model_SubscriptionGroup) => string;
  onChange: (id: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const listboxId = useId();
  const selected = value != null ? groups.find((g) => g.id === value) : undefined;
  const label = value == null ? unboundLabel : (selected ? formatLabel(selected) : `#${value}`);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? listboxId : undefined}
          disabled={disabled}
          className="w-full max-w-[220px] justify-between rounded-lg border-border bg-card font-normal
            text-sm text-foreground hover:bg-md-surface-container-high
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2
            disabled:pointer-events-none disabled:opacity-40"
        >
          <span className="truncate">{label}</span>
          <ChevronDown aria-hidden="true" className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        id={listboxId}
        aria-label={ariaLabel}
        className="w-[280px] rounded-xl border border-border bg-popover p-0 elevation-2 animate-scale-in"
        align="start"
      >
        <Command>
          <CommandInput placeholder={searchPlaceholder} clearable clearLabel={emptyLabel} />
          <CommandList className="max-h-64">
            <CommandEmpty>{emptyLabel}</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="__unbind_admin_group__"
                onSelect={() => { onChange(null); setOpen(false); }}
              >
                <span className="text-muted-foreground">{unbindLabel}</span>
              </CommandItem>
              {groups.map((g) => (
                <CommandItem
                  key={g.id}
                  value={formatLabel(g)}
                  onSelect={() => { onChange(g.id ?? null); setOpen(false); }}
                >
                  <span className="truncate">{formatLabel(g)}</span>
                  {g.id === value && <span className="sr-only">✓</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// ── Bound-subscription single-select ─────────────────────────────────────────
// Binds a gateway device to one customer subscription (for billing). Searchable
// popover; selecting sends bound_subscription_id, the Unbind item sends null.

function boundSubLabel(s: SubItem): string {
  return `${s.customer_email || '—'} · ${s.plan_name || '—'} · #${s.id}`;
}

function BoundSubSelect({
  subs, value, disabled, unboundLabel, searchPlaceholder, emptyLabel, unbindLabel, onChange, ariaLabel,
}: {
  subs: SubItem[];
  value: number | null;
  disabled?: boolean;
  unboundLabel: string;
  ariaLabel: string;
  searchPlaceholder: string;
  emptyLabel: string;
  unbindLabel: string;
  onChange: (id: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const listboxId = useId();

  const selected = value != null ? subs.find((s) => s.id === value) : undefined;
  const label = value == null ? unboundLabel : (selected ? boundSubLabel(selected) : `#${value}`);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? listboxId : undefined}
          disabled={disabled}
          className="w-full max-w-[240px] justify-between rounded-lg border-border bg-card font-normal
            text-sm text-foreground hover:bg-md-surface-container-high
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2
            disabled:pointer-events-none disabled:opacity-40"
        >
          <span className="truncate">{label}</span>
          <ChevronDown aria-hidden="true" className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        id={listboxId}
        aria-label={ariaLabel}
        className="w-[300px] rounded-xl border border-border bg-popover p-0 elevation-2 animate-scale-in"
        align="start"
      >
        <Command>
          <CommandInput placeholder={searchPlaceholder} clearable clearLabel={emptyLabel} />
          <CommandList className="max-h-64">
            <CommandEmpty>{emptyLabel}</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="__unbind__"
                onSelect={() => { onChange(null); setOpen(false); }}
              >
                <span className="text-muted-foreground">{unbindLabel}</span>
              </CommandItem>
              {subs.map((s) => (
                <CommandItem
                  key={s.id}
                  value={`${boundSubLabel(s)}`}
                  onSelect={() => { onChange(s.id ?? null); setOpen(false); }}
                >
                  <span className="truncate">{boundSubLabel(s)}</span>
                  {s.id === value && <span className="sr-only">✓</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
