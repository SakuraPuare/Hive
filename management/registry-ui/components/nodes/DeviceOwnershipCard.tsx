import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { AdminService, type model_Customer, type model_Node } from '@/src/generated/client';
import { sessionApi } from '@/lib/openapi-session';
import { getErrorMessage } from '@/lib/i18n';
import { useCurrentUser } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Link2, UserCheck, UserX } from 'lucide-react';

/**
 * The registry may return timestamps as RFC3339 ("2026-12-21T15:36:40Z") or
 * the legacy zone-less UTC layout ("2026-12-21 15:36:40"). Normalize both.
 */
function normalizeUtcTimestamp(value: string) {
  return value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
}

/**
 * Operator view and controls for device ownership. The customer portal claims
 * devices with a claim code; this card lets an operator bind/unbind the same
 * owner_customer_id directly without logging in as a customer.
 */
export function DeviceOwnershipCard({ node, onChanged }: {
  node: model_Node;
  onChanged?: (node: model_Node) => void;
}) {
  const t = useTranslations('deviceOwnership');
  const tCommon = useTranslations('common');
  const fmt = useFormat();
  const toast = useToast();
  const { user } = useCurrentUser();
  const canWrite = !!user?.can('node:write');
  const canReadCustomers = !!user?.can('customer:read');
  const ownerId = node.owner_customer_id ?? null;

  const [owner, setOwner] = useState<model_Customer | null>(null);
  const [ownerError, setOwnerError] = useState('');
  const [ownerLoading, setOwnerLoading] = useState(false);

  const [assignOpen, setAssignOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState<model_Customer[]>([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customersError, setCustomersError] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [customerIdInput, setCustomerIdInput] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  const [unassignOpen, setUnassignOpen] = useState(false);
  const [unassignError, setUnassignError] = useState('');

  useEffect(() => {
    setOwner(null);
    setOwnerError('');
    setOwnerLoading(false);
    if (ownerId == null || !canReadCustomers) return;
    let cancelled = false;
    setOwnerLoading(true);
    sessionApi(AdminService.adminGetCustomer({ id: ownerId }))
      .then((detail) => {
        if (!cancelled) setOwner(detail.customer ?? null);
      })
      .catch((e: unknown) => {
        if (!cancelled) setOwnerError(getErrorMessage(e, t('lookupFailed')));
      })
      .finally(() => {
        if (!cancelled) setOwnerLoading(false);
      });
    return () => { cancelled = true; };
  }, [ownerId, canReadCustomers, t]);

  useEffect(() => {
    if (!assignOpen || !canReadCustomers) return;
    let cancelled = false;
    setCustomersLoading(true);
    setCustomersError('');
    const timer = window.setTimeout(() => {
      sessionApi(AdminService.adminListCustomers({ search: query.trim() || undefined, limit: 50 }))
        .then((res) => {
          if (!cancelled) setCustomers(res.items ?? []);
        })
        .catch((e: unknown) => {
          if (!cancelled) {
            setCustomers([]);
            setCustomersError(getErrorMessage(e, t('customersFailed')));
          }
        })
        .finally(() => {
          if (!cancelled) setCustomersLoading(false);
        });
    }, query ? 250 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [assignOpen, canReadCustomers, query, t]);

  function openAssign() {
    setActionError('');
    setSelectedId(null);
    setQuery('');
    setCustomerIdInput('');
    setAssignOpen(true);
  }

  async function reloadNode() {
    if (!node.mac) return;
    try {
      const updated = await sessionApi(AdminService.nodeGet({ mac: node.mac }));
      onChanged?.(updated);
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, t('reloadFailed')));
    }
  }

  const parsedId = Number(customerIdInput.trim());
  const targetCustomerId = canReadCustomers ? selectedId : (Number.isInteger(parsedId) && parsedId > 0 ? parsedId : null);

  async function assign() {
    if (!node.mac || targetCustomerId == null) return;
    setBusy(true);
    setActionError('');
    try {
      await sessionApi(AdminService.adminAssignDevice({
        mac: node.mac,
        requestBody: { customer_id: targetCustomerId },
      }));
      setAssignOpen(false);
      toast.success(t('assignSuccess'));
      await reloadNode();
    } catch (e: unknown) {
      setActionError(getErrorMessage(e, t('assignFailed')));
    } finally {
      setBusy(false);
    }
  }

  async function unassign() {
    if (!node.mac) return;
    setBusy(true);
    setUnassignError('');
    try {
      await sessionApi(AdminService.adminUnassignDevice({ mac: node.mac }));
      setUnassignOpen(false);
      toast.success(t('unassignSuccess'));
      await reloadNode();
    } catch (e: unknown) {
      setUnassignError(getErrorMessage(e, t('unassignFailed')));
    } finally {
      setBusy(false);
    }
  }

  const fallbackOwner = ownerId != null ? t('customerFallback', { id: ownerId }) : '';
  const ownerName = owner?.nickname || owner?.email || fallbackOwner;

  return (
    <Card className="rounded-xl border bg-card animate-slide-up" style={{ animationDelay: '30ms' }}>
      <CardHeader className="pb-2 pt-5 px-5">
        <CardTitle role="heading" aria-level={2} className="font-display text-base font-600 text-foreground">
          {t('title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 px-5 pb-5">
        {ownerId == null ? (
          <div className="space-y-1">
            <p className="text-sm font-500 text-foreground">{t('unowned')}</p>
            <p className="text-sm text-muted-foreground">{t('unownedHint')}</p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-col gap-1">
              <span className="text-xs font-500 text-muted-foreground uppercase tracking-wide leading-none">
                {t('currentOwner')}
              </span>
              {ownerLoading ? (
                <span className="text-sm text-muted-foreground">{t('loadingOwner')}</span>
              ) : canReadCustomers && owner ? (
                <div className="space-y-0.5">
                  <Link
                    href={`/customers/${ownerId}`}
                    className="inline-flex items-center gap-1 text-sm font-500 text-md-primary hover:underline"
                  >
                    <UserCheck className="size-3.5" aria-hidden="true" />
                    {ownerName}
                  </Link>
                  <p className="text-xs text-muted-foreground break-all">
                    {owner.email} · {fallbackOwner}
                  </p>
                </div>
              ) : (
                <span className="text-sm font-500 text-foreground">{ownerName}</span>
              )}
              {ownerError && <p role="alert" className="text-xs text-destructive">{ownerError}</p>}
            </div>
            {node.claimed_at && (
              <div className="flex flex-col gap-1">
                <span className="text-xs font-500 text-muted-foreground uppercase tracking-wide leading-none">
                  {t('claimedAt')}
                </span>
                <span className="text-sm text-foreground">
                  {fmt.dateTime(normalizeUtcTimestamp(node.claimed_at))}
                </span>
              </div>
            )}
          </div>
        )}

        {node.server_enabled && (
          <p className="text-sm text-muted-foreground">{t('serverEnabledHint')}</p>
        )}

        {actionError && !assignOpen && (
          <p role="alert" className="text-sm text-destructive">{actionError}</p>
        )}

        {canWrite && (
          <div className="flex flex-wrap gap-2">
            {!node.server_enabled && (
              <Button variant={ownerId == null ? 'default' : 'outline'} size="sm" onClick={openAssign}>
                <Link2 className="size-3.5" aria-hidden="true" />
                {ownerId == null ? t('bind') : t('change')}
              </Button>
            )}
            {ownerId != null && (
              <Button variant="outline" size="sm" onClick={() => { setUnassignError(''); setUnassignOpen(true); }}>
                <UserX className="size-3.5" aria-hidden="true" />
                {t('unbind')}
              </Button>
            )}
          </div>
        )}
      </CardContent>

      <Dialog open={assignOpen} onOpenChange={(open) => { if (!busy) setAssignOpen(open); }}>
        <DialogContent size="md" pending={busy} description={t('dialogDescription')}>
          <DialogHeader>
            <DialogTitle>{t('dialogTitle')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {ownerId != null && (
              <p className="text-sm text-muted-foreground">
                {t('currentOwnerHint', { owner: ownerName })}
              </p>
            )}
            {canReadCustomers ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="device-owner-search">{t('searchLabel')}</Label>
                  <Input
                    id="device-owner-search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                    autoComplete="off"
                  />
                </div>
                <div
                  role="listbox"
                  aria-label={t('customerListLabel')}
                  className="max-h-64 overflow-y-auto rounded-lg border border-border divide-y divide-border"
                >
                  {customersLoading ? (
                    <p className="px-3 py-4 text-sm text-muted-foreground">{t('customersLoading')}</p>
                  ) : customersError ? (
                    <p role="alert" className="px-3 py-4 text-sm text-destructive">{customersError}</p>
                  ) : customers.length === 0 ? (
                    <p className="px-3 py-4 text-sm text-muted-foreground">{t('customersEmpty')}</p>
                  ) : (
                    customers.map((c) => {
                      const id = c.id;
                      const selected = id != null && selectedId === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => { if (id != null) setSelectedId(id); }}
                          className={`flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left text-sm transition-colors hover:bg-md-surface-container-high ${selected ? 'bg-md-secondary-container' : ''}`}
                        >
                          <span className="font-500 text-foreground">{c.nickname || c.email || `#${id}`}</span>
                          <span className="text-xs text-muted-foreground break-all">{c.email} · #{id}</span>
                          {c.status && c.status !== 'active' && (
                            <span className="text-xs text-destructive">{c.status}</span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="device-owner-customer-id">{t('customerIdLabel')}</Label>
                <Input
                  id="device-owner-customer-id"
                  inputMode="numeric"
                  value={customerIdInput}
                  onChange={(e) => setCustomerIdInput(e.target.value)}
                  placeholder={t('customerIdPlaceholder')}
                  autoComplete="off"
                />
              </div>
            )}
            {actionError && assignOpen && (
              <p role="alert" className="text-sm text-destructive">{actionError}</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setAssignOpen(false)}>
              {tCommon('cancel')}
            </Button>
            <Button disabled={busy || targetCustomerId == null} loading={busy} onClick={() => void assign()}>
              {t('confirmBind')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={unassignOpen} onOpenChange={(open) => { if (!busy) setUnassignOpen(open); }}>
        <AlertDialogContent pending={busy}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('unbindTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('unbindDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          {unassignError && <p role="alert" className="text-sm text-destructive">{unassignError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              destructive
              loading={busy}
              loadingLabel={tCommon('saving')}
              onClick={(e) => { e.preventDefault(); void unassign(); }}
            >
              {t('unbindConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
