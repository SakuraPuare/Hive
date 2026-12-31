import { CustomerSubscriptionInput, customerSubscriptionToken } from '@/components/CustomerSubscriptionInput';
import React, { useCallback, useDeferredValue, useEffect, useId, useState } from 'react';
import {
  AdminService,
  SubscriptionService,
} from '@/src/generated/client';
import type { model_Node, model_RelayNode, model_SubscriptionGroup } from '@/src/generated/client';
import { apiPath, sessionApi } from '@/lib/openapi-session';
import { getErrorMessage } from '@/lib/i18n';
import { useClipboard } from '@/lib/use-clipboard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useToast } from '@/components/ui/toast';
import { BookOpen, Download, QrCode } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useLocale, useTranslations } from 'next-intl';
import { useCurrentUser } from '@/lib/auth';
import { PageContainer } from '@/components/ui/page-container';
import { PageHeader } from '@/components/ui/page-header';
import { nodeLocation } from '@/lib/locations';

type RelayFormState = {
  url: string;
  name: string;
  uuid: string;
  server: string;
  port: string;
  sni: string;
  host: string;
  path: string;
  enabled: boolean;
};

const emptyRelayForm = (): RelayFormState => ({
  url: '',
  name: '',
  uuid: '',
  server: '',
  port: '443',
  sni: '',
  host: '',
  path: '/ray?ed=2560',
  enabled: true,
});

function parseRelayVLESSLink(raw: string): Partial<RelayFormState> {
  const u = new URL(raw.trim());
  if (u.protocol !== 'vless:') throw new Error('not vless');
  const decode = (value: string) => {
    try { return decodeURIComponent(value); } catch { return value; }
  };
  return {
    name: decode(u.hash.replace(/^#/, '')),
    uuid: decode(u.username),
    server: u.hostname,
    port: u.port || '443',
    sni: u.searchParams.get('sni') ?? '',
    host: u.searchParams.get('host') ?? '',
    path: u.searchParams.get('path') ?? '/',
  };
}

export default function Subscriptions() {
  const t = useTranslations('subscriptions');
  const locale = useLocale();
  const tCommon = useTranslations('common');
  const tNav = useTranslations('nav');
  const tNodes = useTranslations('nodes');
  const { user } = useCurrentUser();
  const canWrite = user?.can('subscription:write') ?? false;
  const toast = useToast();
  const [customerSubscription, setCustomerSubscription] = useState('');
  const [groupFormat, setGroupFormat] = useState<'auto' | 'clash' | 'vless'>('auto');
  const customerToken = customerSubscriptionToken(customerSubscription);
  // The origin is resolved after mount: reading window during render would make
  // the server (relative paths) and the first client render (absolute URLs)
  // disagree. Empty origin keeps the first client render identical to the
  // server's; links appear once the effect runs.
  const [origin, setOrigin] = useState('');
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const shareURL = (path: string) => {
    const rel = apiPath(path);
    if (/^https?:\/\//i.test(rel)) return rel;
    return origin ? `${origin}${rel}` : undefined;
  };
  const scopedURL = (path: string) => customerToken ? shareURL(`${path}?subscription=${encodeURIComponent(customerToken)}`) : undefined;
  // The existing group token identifies the group; format only changes the
  // representation. An optional customer subscription changes the identity
  // and applies customer quotas and plan ∩ group nodes.
  const groupURL = (group: model_SubscriptionGroup) => {
    if (!group.token) return undefined;
    const query = new URLSearchParams();
    if (customerToken) query.set('subscription', customerToken);
    if (groupFormat !== 'auto') query.set('format', groupFormat);
    const suffix = query.size ? `?${query}` : '';
    return shareURL(`/s/${encodeURIComponent(group.token)}${suffix}`);
  };

  const createNameId = useId();
  const createErrorId = useId();
  const renameNameId = useId();
  const renameErrorId = useId();
  const editSearchId = useId();
  const groupFormatId = useId();
  const groupFormatHintId = useId();

  const [preview, setPreview] = useState('');
  const [previewType, setPreviewType] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function previewClash() {
    setLoading(true);
    setError('');
    try {
      const txt = await sessionApi(SubscriptionService.subscriptionClash({ subscription: customerToken }));
      setPreview(txt);
      setPreviewType('Clash YAML');
    } catch (e: unknown) {
      setError(getErrorMessage(e, t('previewFailed', { type: 'Clash YAML' })));
    } finally {
      setLoading(false);
    }
  }

  async function previewVless() {
    setLoading(true);
    setError('');
    try {
      const txt = await sessionApi(SubscriptionService.subscriptionVless({ subscription: customerToken }));
      setPreview(txt);
      setPreviewType('VLESS');
    } catch (e: unknown) {
      setError(getErrorMessage(e, t('previewFailed', { type: 'VLESS' })));
    } finally {
      setLoading(false);
    }
  }

  const [groups, setGroups] = useState<model_SubscriptionGroup[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsError, setGroupsError] = useState('');

  const loadGroups = useCallback(async () => {
    setGroupsLoading(true);
    setGroupsError('');
    try {
      setGroups(await sessionApi(AdminService.adminListSubscriptionGroups()) ?? []);
    } catch (e: unknown) {
      setGroupsError(getErrorMessage(e, tCommon('loading')));
    } finally {
      setGroupsLoading(false);
    }
    // tCommon intentionally omitted: useTranslations returns a new identity each
    // render, so including it would make loadGroups unstable and re-fire the
    // effect that calls it, causing an infinite update loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (user?.can('subscription:read')) loadGroups();
  }, [user, loadGroups]);

  const [relays, setRelays] = useState<model_RelayNode[]>([]);
  const [relaysLoading, setRelaysLoading] = useState(false);
  const [relaysError, setRelaysError] = useState('');
  const [relayToken, setRelayToken] = useState('');
  const [relayTokenError, setRelayTokenError] = useState('');

  const loadRelays = useCallback(async () => {
    setRelaysLoading(true);
    setRelaysError('');
    try {
      setRelays(await sessionApi(AdminService.adminListRelayNodes()) ?? []);
    } catch (e: unknown) {
      setRelaysError(getErrorMessage(e, tCommon('loading')));
    } finally {
      setRelaysLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadRelayToken = useCallback(async () => {
    setRelayTokenError('');
    try {
      const resp = await sessionApi(AdminService.adminGetRelaySubscriptionToken());
      setRelayToken(resp?.token ?? '');
    } catch (e: unknown) {
      setRelayTokenError(getErrorMessage(e, tCommon('loading')));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (user?.can('subscription:read')) {
      loadRelays();
      loadRelayToken();
    }
  }, [user, loadRelays, loadRelayToken]);

  const relaySubscriptionURL = (format: 'clash' | 'vless') => {
    if (!relayToken) return undefined;
    return shareURL(`/r/${encodeURIComponent(relayToken)}?format=${format}`);
  };

  const [copiedRelay, setCopiedRelay] = useState<string | null>(null);
  async function copyRelayValue(key: string, value: string | undefined) {
    if (!value) return;
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedRelay(key);
      setTimeout(() => setCopiedRelay(null), 1500);
      toast.success(t('linkCopied'));
    } else {
      toast.error(t('linkCopyFailed'));
    }
  }

  const [relayDialogOpen, setRelayDialogOpen] = useState(false);
  const [editingRelay, setEditingRelay] = useState<model_RelayNode | null>(null);
  const [relayForm, setRelayForm] = useState<RelayFormState>(emptyRelayForm);
  const [relayURLInvalid, setRelayURLInvalid] = useState(false);
  const [savingRelay, setSavingRelay] = useState(false);
  const [relaySaveError, setRelaySaveError] = useState('');
  const [deleteRelayTarget, setDeleteRelayTarget] = useState<model_RelayNode | null>(null);
  const [deletingRelay, setDeletingRelay] = useState(false);
  const [resetRelayTokenOpen, setResetRelayTokenOpen] = useState(false);
  const [resettingRelayToken, setResettingRelayToken] = useState(false);

  function openCreateRelay() {
    setEditingRelay(null);
    setRelayForm(emptyRelayForm());
    setRelayURLInvalid(false);
    setRelaySaveError('');
    setRelayDialogOpen(true);
  }

  function openEditRelay(relay: model_RelayNode) {
    setEditingRelay(relay);
    setRelayForm({
      url: '',
      name: relay.name ?? '',
      uuid: relay.uuid ?? '',
      server: relay.server ?? '',
      port: String(relay.port ?? 443),
      sni: relay.sni ?? '',
      host: relay.host ?? '',
      path: relay.path ?? '/',
      enabled: relay.enabled ?? true,
    });
    setRelayURLInvalid(false);
    setRelaySaveError('');
    setRelayDialogOpen(true);
  }

  function handleRelayURLChange(value: string) {
    setRelayForm((prev) => ({ ...prev, url: value }));
    if (!value.trim()) {
      setRelayURLInvalid(false);
      return;
    }
    try {
      const parsed = parseRelayVLESSLink(value);
      setRelayForm((prev) => ({ ...prev, ...parsed, url: value }));
      setRelayURLInvalid(false);
    } catch {
      setRelayURLInvalid(true);
    }
  }

  async function handleSaveRelay() {
    setSavingRelay(true);
    setRelaySaveError('');
    try {
      const body = {
        name: relayForm.name.trim(),
        uuid: relayForm.uuid.trim(),
        server: relayForm.server.trim(),
        port: Number(relayForm.port) || 443,
        sni: relayForm.sni.trim(),
        host: relayForm.host.trim(),
        path: relayForm.path.trim(),
        enabled: relayForm.enabled,
      };
      if (editingRelay?.id) {
        await sessionApi(AdminService.adminUpdateRelayNode({ id: editingRelay.id, requestBody: body }));
      } else {
        await sessionApi(AdminService.adminCreateRelayNode({ requestBody: body }));
      }
      setRelayDialogOpen(false);
      toast.success(t('relayNodeSaved'));
      loadRelays();
    } catch (e: unknown) {
      setRelaySaveError(getErrorMessage(e, t('relayNodeSaveFailed')));
    } finally {
      setSavingRelay(false);
    }
  }

  async function confirmDeleteRelay() {
    if (!deleteRelayTarget?.id) return;
    setDeletingRelay(true);
    try {
      await sessionApi(AdminService.adminDeleteRelayNode({ id: deleteRelayTarget.id }));
      toast.success(t('relayNodeDeleted'));
      setDeleteRelayTarget(null);
      loadRelays();
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, t('relayNodeDeleteFailed')));
    } finally {
      setDeletingRelay(false);
    }
  }

  async function confirmResetRelayToken() {
    setResettingRelayToken(true);
    try {
      const resp = await sessionApi(AdminService.adminResetRelaySubscriptionToken());
      setRelayToken(resp?.token ?? '');
      toast.success(t('relayTokenReset'));
      setResetRelayTokenOpen(false);
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, t('resetRelayTokenFailed')));
    } finally {
      setResettingRelayToken(false);
    }
  }

  const relayURLId = useId();
  const relayNameId = useId();
  const relayUUIDId = useId();
  const relayServerId = useId();
  const relayPortId = useId();
  const relaySNIId = useId();
  const relayHostId = useId();
  const relayPathId = useId();
  const relayEnabledId = useId();
  const relaySaveErrorId = useId();

  const { copy: copyToClipboard } = useClipboard();
  const [copiedId, setCopiedId] = useState<number | null>(null);
  async function copyLink(group: model_SubscriptionGroup) {
    const url = groupURL(group);
    if (!url) return;
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopiedId(group.id ?? null);
      setTimeout(() => setCopiedId(null), 1500);
      toast.success(t('linkCopied'));
    } else {
      toast.error(t('linkCopyFailed'));
    }
  }

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  async function handleCreate() {
    if (!newName.trim()) return;
    setCreating(true);
    setCreateError('');
    try {
      await sessionApi(
        AdminService.adminCreateSubscriptionGroup({ requestBody: { name: newName.trim() } }),
      );
      setCreateOpen(false);
      setNewName('');
      toast.success(t('groupCreated'));
      loadGroups();
    } catch (e: unknown) {
      setCreateError(getErrorMessage(e, t('groupCreateFailed')));
    } finally {
      setCreating(false);
    }
  }

  const [renameTarget, setRenameTarget] = useState<model_SubscriptionGroup | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState('');

  function openRename(group: model_SubscriptionGroup) {
    setRenameTarget(group);
    setRenameName(group.name ?? '');
    setRenameError('');
  }

  async function handleRename() {
    if (!renameTarget?.id || !renameName.trim()) return;
    setRenaming(true);
    setRenameError('');
    try {
      await sessionApi(
        AdminService.adminUpdateSubscriptionGroup({
          id: renameTarget.id,
          requestBody: { name: renameName.trim() },
        }),
      );
      setRenameTarget(null);
      toast.success(t('groupRenamed'));
      loadGroups();
    } catch (e: unknown) {
      setRenameError(getErrorMessage(e, t('groupRenameFailed')));
    } finally {
      setRenaming(false);
    }
  }

  const [deleteTarget, setDeleteTarget] = useState<model_SubscriptionGroup | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [resetTarget, setResetTarget] = useState<model_SubscriptionGroup | null>(null);
  const [resetting, setResetting] = useState(false);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await sessionApi(AdminService.adminDeleteSubscriptionGroup({ id: deleteTarget.id! }));
      toast.success(t('groupDeleted'));
      setDeleteTarget(null);
      loadGroups();
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, t('groupDeleteFailed')));
    } finally {
      setDeleting(false);
    }
  }

  async function confirmResetToken() {
    if (!resetTarget) return;
    setResetting(true);
    try {
      await sessionApi(AdminService.adminResetSubscriptionGroupToken({ id: resetTarget.id! }));
      toast.success(t('tokenReset'));
      setResetTarget(null);
      loadGroups();
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, t('resetTokenFailed')));
    } finally {
      setResetting(false);
    }
  }

  const [editGroup, setEditGroup] = useState<model_SubscriptionGroup | null>(null);
  const [allNodes, setAllNodes] = useState<model_Node[]>([]);
  const [allRelays, setAllRelays] = useState<model_RelayNode[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [nodeSearch, setNodeSearch] = useState('');
  const [savingNodes, setSavingNodes] = useState(false);
  const [saveNodesError, setSaveNodesError] = useState('');
  const [nodesLoading, setNodesLoading] = useState(false);
  const [nodesLoadError, setNodesLoadError] = useState('');

  async function openEditNodes(group: model_SubscriptionGroup) {
    setEditGroup(group);
    setSaveNodesError('');
    setNodeSearch('');
    setAllNodes([]);
    setAllRelays([]);
    setSelectedKeys(new Set());
    setNodesLoading(true);
    setNodesLoadError('');
    try {
      const [nodes, members, relays] = await Promise.all([
        sessionApi(AdminService.nodesList({})),
        sessionApi(AdminService.adminGetSubscriptionGroupNodes({ id: group.id! })),
        sessionApi(AdminService.adminListRelayNodes()),
      ]);
      setAllNodes(nodes);
      setAllRelays(relays ?? []);
      setSelectedKeys(new Set(members));
    } catch (e: unknown) {
      setNodesLoadError(getErrorMessage(e, t('groupNodesLoadFailed')));
    } finally {
      setNodesLoading(false);
    }
  }

  function toggleKey(key: string) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function handleSaveNodes() {
    if (!editGroup) return;
    setSavingNodes(true);
    setSaveNodesError('');
    try {
      await sessionApi(
        AdminService.adminSetSubscriptionGroupNodes({
          id: editGroup.id!,
          requestBody: { nodes: Array.from(selectedKeys) },
        }),
      );
      setEditGroup(null);
      toast.success(t('groupNodesSaved'));
      loadGroups();
    } catch (e: unknown) {
      setSaveNodesError(getErrorMessage(e, t('groupNodesSaveFailed')));
    } finally {
      setSavingNodes(false);
    }
  }

  const deferredNodeSearch = useDeferredValue(nodeSearch);
  const filteredNodes = allNodes.filter((n) => {
    const q = deferredNodeSearch.toLowerCase();
    return (
      (n.hostname ?? '').toLowerCase().includes(q) ||
      nodeLocation(n, locale).toLowerCase().includes(q) ||
      (n.mac ?? '').toLowerCase().includes(q)
    );
  });
  const filteredRelays = allRelays.filter((r) => {
    const q = deferredNodeSearch.toLowerCase();
    return (
      (r.name ?? '').toLowerCase().includes(q) ||
      (r.server ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <PageContainer width="wide">
      <PageHeader
        icon={<BookOpen />}
        title={tNav('subscriptions')}
        description={t('vlessDesc')}
      />

      <CustomerSubscriptionInput value={customerSubscription} onChange={setCustomerSubscription} />

      {/* Subscription format cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card
          className="bg-card border rounded-xl animate-slide-up"
          style={{ animationDelay: '40ms' }}
        >
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-md-primary-container">
                <Download className="h-4 w-4 text-md-on-primary-container" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="font-display text-base font-600">{t('vless')}</CardTitle>
                <CardDescription className="text-xs">{t('vlessDesc')}</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex gap-2 pt-0">
            <Button
              variant="outline"
              className="state-layer rounded-lg text-sm font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              asChild
            >
              <a href={scopedURL('/subscription')} target="_blank" rel="noopener noreferrer">
                <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                {tCommon('download')}
              </a>
            </Button>
            <Button
              variant="secondary"
              className="state-layer rounded-lg text-sm font-500 bg-md-secondary-container text-md-on-secondary-container hover:bg-md-secondary-container focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={previewVless}
              disabled={loading || !customerToken}
            >
              {tCommon('preview')}
            </Button>
          </CardContent>
        </Card>

        <Card
          className="bg-card border rounded-xl animate-slide-up"
          style={{ animationDelay: '80ms' }}
        >
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-md-tertiary-container">
                <Download className="h-4 w-4 text-md-on-tertiary-container" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="font-display text-base font-600">{t('clashMihomo')}</CardTitle>
                <CardDescription className="text-xs">{t('clashDesc')}</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex gap-2 pt-0">
            <Button
              variant="outline"
              className="state-layer rounded-lg text-sm font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              asChild
            >
              <a href={scopedURL('/subscription/clash')} target="_blank" rel="noopener noreferrer">
                <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                {tCommon('download')}
              </a>
            </Button>
            <Button
              variant="secondary"
              className="state-layer rounded-lg text-sm font-500 bg-md-secondary-container text-md-on-secondary-container hover:bg-md-secondary-container focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={previewClash}
              disabled={loading || !customerToken}
            >
              {tCommon('preview')}
            </Button>
          </CardContent>
        </Card>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-md-error-container bg-md-error-container px-4 py-3 animate-fade-in">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-md-error shrink-0" />
          <p className="text-sm text-md-on-error-container">{error}</p>
        </div>
      )}

      {preview && (
        <Card className="bg-card border rounded-xl animate-scale-in">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <CardTitle className="font-display text-base font-600">
              {t('previewLabel', { type: previewType })}
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="state-layer h-8 rounded-lg px-3 text-xs font-500 text-muted-foreground focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={() => setPreview('')}
            >
              {tCommon('clear')}
            </Button>
          </CardHeader>
          <CardContent>
            <pre className="max-h-96 overflow-auto rounded-xl bg-md-surface-container-high p-4 text-xs whitespace-pre-wrap break-all text-foreground">
              {preview}
            </pre>
          </CardContent>
        </Card>
      )}

      {user?.can('subscription:read') && (
        <div className="space-y-4 animate-slide-up" style={{ animationDelay: '110ms' }}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-600 text-foreground">{t('relayNodes')}</h2>
              <p className="text-xs text-muted-foreground">{t('relayNodesDesc')}</p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="state-layer h-8 rounded-lg px-3 text-xs font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
                onClick={() => { loadRelays(); loadRelayToken(); }}
                disabled={relaysLoading}
              >
                {tCommon('refresh')}
              </Button>
              {canWrite && (
                <Button
                  size="sm"
                  className="state-layer ripple h-8 rounded-lg px-3 text-xs font-500 bg-md-primary text-md-on-primary elevation-1 focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
                  onClick={openCreateRelay}
                >
                  {t('createRelayNode')}
                </Button>
              )}
            </div>
          </div>

          <Card className="bg-card border rounded-xl">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle className="font-display text-base font-600">{t('relaySubscription')}</CardTitle>
                  <CardDescription className="text-xs">{t('relaySubHint')}</CardDescription>
                </div>
                {canWrite && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="state-layer h-8 rounded-lg px-3 text-xs font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
                    disabled={!relayToken}
                    onClick={() => setResetRelayTokenOpen(true)}
                  >
                    {t('resetRelayToken')}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
              {(relaysError || relayTokenError) && (
                <div role="alert" className="flex items-center gap-2 rounded-xl border border-md-error-container bg-md-error-container px-3 py-2">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-md-error shrink-0" />
                  <p className="text-sm text-md-on-error-container">{relaysError || relayTokenError}</p>
                </div>
              )}
              {(['clash', 'vless'] as const).map((format) => {
                const url = relaySubscriptionURL(format);
                const key = `relay-sub-${format}`;
                return (
                  <div key={format} className="flex flex-wrap items-center gap-2">
                    <span className="w-28 shrink-0 text-xs font-500 text-muted-foreground">
                      {format === 'clash' ? t('clashMihomo') : t('vless')}
                    </span>
                    <code
                      className="min-w-0 flex-1 truncate rounded-lg bg-md-surface-container-high px-2 py-1 text-xs text-foreground font-mono"
                      title={url ?? ''}
                    >
                      {url ?? ''}
                    </code>
                    <Button
                      variant="ghost"
                      size="sm"
                      className={`state-layer h-6 px-2 rounded-lg text-xs font-500 focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1 ${
                        copiedRelay === key
                          ? 'bg-md-tertiary-container text-md-on-tertiary-container'
                          : 'text-muted-foreground'
                      }`}
                      disabled={!url}
                      onClick={() => copyRelayValue(key, url)}
                    >
                      {copiedRelay === key ? t('copied') : t('copyLink')}
                    </Button>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('showQr')}
                          disabled={!url}
                          className="state-layer size-6 p-0 rounded-lg text-muted-foreground focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1"
                        >
                          <QrCode className="size-3.5" aria-hidden="true" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent aria-label={t('showQr')} className="w-auto p-4" align="end">
                        <div className="flex flex-col items-center gap-2">
                          <div className="rounded-lg bg-white p-3">
                            {url && <QRCodeSVG value={url} size={160} level="M" />}
                          </div>
                          <p className="max-w-[180px] text-center text-xs text-muted-foreground">{t('qrHint')}</p>
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {relaysLoading ? (
            <div role="status" aria-busy="true" className="flex items-center justify-center py-10">
              <p className="text-sm text-muted-foreground">{tCommon('loading')}</p>
            </div>
          ) : relays.length === 0 ? (
            <div role="status" className="flex flex-col items-center justify-center rounded-xl border bg-card py-10 gap-3">
              <p className="text-sm font-500 text-muted-foreground">{t('noRelayNodes')}</p>
            </div>
          ) : (
            <div className="rounded-xl border overflow-x-auto bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-md-surface-container-high">
                    <th className="px-4 py-3 text-left text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('groupName')}</th>
                    <th className="px-4 py-3 text-left text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('colAddress')}</th>
                    <th className="px-4 py-3 text-left text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('colSNI')}</th>
                    <th className="px-4 py-3 text-left text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('colPath')}</th>
                    <th className="px-4 py-3 text-left text-xs font-500 text-muted-foreground uppercase tracking-wide">{tNodes('colStatus')}</th>
                    <th className="px-4 py-3 text-left text-xs font-500 text-muted-foreground uppercase tracking-wide">{tNodes('colActions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {relays.map((relay) => {
                    const key = `relay-node-${relay.id}`;
                    return (
                      <tr key={relay.id} className="border-b last:border-0 hover-state">
                        <td className="px-4 py-3 font-display font-600 text-sm text-foreground">{relay.name}</td>
                        <td className="px-4 py-3">
                          <code className="rounded-lg bg-md-surface-container-high px-2 py-1 text-xs font-mono">
                            {relay.server}:{relay.port}
                          </code>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div>{relay.sni}</div>
                          {relay.host && relay.host !== relay.sni && (
                            <div className="text-muted-foreground">{relay.host}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <code className="text-xs font-mono">{relay.path}</code>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-500 ${
                            relay.enabled
                              ? 'bg-md-primary-container text-md-on-primary-container'
                              : 'bg-md-surface-container-high text-muted-foreground'
                          }`}>
                            {relay.enabled ? tNodes('filterEnabled') : tNodes('filterDisabled')}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              className={`state-layer h-7 rounded-lg px-2.5 text-xs font-500 focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1 ${
                                copiedRelay === key
                                  ? 'bg-md-tertiary-container text-md-on-tertiary-container'
                                  : 'text-muted-foreground'
                              }`}
                              disabled={!relay.vless_link}
                              onClick={() => copyRelayValue(key, relay.vless_link)}
                            >
                              {copiedRelay === key ? t('copied') : t('relayNodeVLESSLink')}
                            </Button>
                            {canWrite && (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="state-layer h-7 rounded-lg px-2.5 text-xs font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1"
                                  onClick={() => openEditRelay(relay)}
                                >
                                  {tCommon('edit')}
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="state-layer h-7 rounded-lg px-2.5 text-xs font-500 border border-md-error-container text-destructive hover:bg-md-error-container/30 focus-visible:ring-2 focus-visible:ring-md-error focus-visible:ring-offset-1"
                                  onClick={() => setDeleteRelayTarget(relay)}
                                >
                                  {tCommon('delete')}
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {user?.can('subscription:read') && (
        <div className="space-y-4 animate-slide-up" style={{ animationDelay: '120ms' }}>
          {/* Section toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl font-600 text-foreground">{t('subscriptionGroups')}</h2>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="state-layer h-8 rounded-lg px-3 text-xs font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
                onClick={loadGroups}
                disabled={groupsLoading}
              >
                {tCommon('refresh')}
              </Button>
              {canWrite && (
                <Button
                  size="sm"
                  className="state-layer ripple h-8 rounded-lg px-3 text-xs font-500 bg-md-primary text-md-on-primary elevation-1 focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
                  onClick={() => { setNewName(''); setCreateError(''); setCreateOpen(true); }}
                >
                  {t('createGroup')}
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor={groupFormatId}>{t('groupFormat')}</Label>
            <Select value={groupFormat} onValueChange={(value) => setGroupFormat(value as typeof groupFormat)}>
              <SelectTrigger id={groupFormatId} aria-describedby={groupFormatHintId} className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">{t('groupFormatAuto')}</SelectItem>
                <SelectItem value="clash">{t('clashMihomo')}</SelectItem>
                <SelectItem value="vless">{t('vless')}</SelectItem>
              </SelectContent>
            </Select>
            <p id={groupFormatHintId} className="text-xs text-muted-foreground">{t('groupFormatHint')}</p>
          </div>

          {groupsError && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-md-error-container bg-md-error-container px-4 py-3">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-md-error shrink-0" />
              <p className="text-sm text-md-on-error-container">{groupsError}</p>
            </div>
          )}

          {groupsLoading ? (
            <div role="status" aria-busy="true" className="flex items-center justify-center py-16">
              <div className="flex flex-col items-center gap-4">
                {/* M3 circular progress indicator */}
                <div className="relative h-10 w-10">
                  <svg
                    aria-hidden="true"
                    className="h-10 w-10 animate-spin"
                    viewBox="0 0 40 40"
                    fill="none"
                    style={{ animationDuration: '1.2s', animationTimingFunction: 'var(--ease-standard)' }}
                  >
                    <circle
                      cx="20" cy="20" r="16"
                      stroke="hsl(var(--md-outline-variant))"
                      strokeWidth="4"
                    />
                    <circle
                      cx="20" cy="20" r="16"
                      stroke="hsl(var(--md-primary))"
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeDasharray="60 40"
                      strokeDashoffset="0"
                    />
                  </svg>
                </div>
                <p className="text-sm text-muted-foreground">{tCommon('loading')}</p>
              </div>
            </div>
          ) : groups.length === 0 ? (
            <div role="status" className="flex flex-col items-center justify-center rounded-xl border bg-card py-16 gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-md-surface-container-high">
                <Download className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              </div>
              <p className="text-sm font-500 text-muted-foreground">{t('noGroups')}</p>
              {canWrite && (
                <Button
                  size="sm"
                  className="state-layer ripple h-9 rounded-lg px-4 text-sm font-500 bg-md-primary text-md-on-primary elevation-1 focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
                  onClick={() => { setNewName(''); setCreateError(''); setCreateOpen(true); }}
                >
                  {t('createFirstGroup')}
                </Button>
              )}
            </div>
          ) : (
            <div className="rounded-xl border overflow-x-auto bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-md-surface-container-high">
                    <th className="px-4 py-3 text-left text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('groupName')}</th>
                    <th className="px-4 py-3 text-left text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('colNodeCount')}</th>
                    <th className="px-4 py-3 text-left text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('colSubLink')}</th>
                    {canWrite && <th className="px-4 py-3 text-left text-xs font-500 text-muted-foreground uppercase tracking-wide">{tNodes('colActions')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g, i) => (
                    <tr
                      key={g.id}
                      className="border-b last:border-0 hover-state animate-slide-up"
                      style={{ animationDelay: `${i * 30}ms` }}
                    >
                      <td className="px-4 py-3 font-display font-600 text-sm text-foreground">{g.name}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-500 bg-md-primary-container text-md-on-primary-container">
                          {g.node_count}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <code className="max-w-[280px] truncate rounded-lg bg-md-surface-container-high px-2 py-1 text-xs text-foreground font-mono" title={groupURL(g) ?? ''}>
                            {groupURL(g) ?? ''}
                          </code>
                          <Button
                            variant="ghost"
                            size="sm"
                            className={`state-layer h-6 px-2 rounded-lg text-xs font-500 focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1 ${
                              copiedId === g.id
                                ? 'bg-md-tertiary-container text-md-on-tertiary-container'
                                : 'text-muted-foreground'
                            }`}
                            disabled={!groupURL(g)}
                            onClick={() => copyLink(g)}
                          >
                            {copiedId === g.id ? t('copied') : t('copyLink')}
                          </Button>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={t('showQr')}
                                disabled={!groupURL(g)}
                                className="state-layer size-6 p-0 rounded-lg text-muted-foreground focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1"
                              >
                                <QrCode className="size-3.5" aria-hidden="true" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent aria-label={t('showQr')} className="w-auto p-4" align="end">
                              <div className="flex flex-col items-center gap-2">
                                <div className="rounded-lg bg-white p-3">
                                  {groupURL(g) && <QRCodeSVG value={groupURL(g) ?? ''} size={160} level="M" />}
                                </div>
                                <p className="max-w-[180px] text-center text-xs text-muted-foreground">{t('qrHint')}</p>
                              </div>
                            </PopoverContent>
                          </Popover>
                        </div>
                      </td>
                      {canWrite && (
                        <td className="px-4 py-3">
                          <div className="flex gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              className="state-layer h-7 rounded-lg px-2.5 text-xs font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1"
                              onClick={() => openEditNodes(g)}
                            >
                              {t('editGroupNodes')}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="state-layer h-7 rounded-lg px-2.5 text-xs font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1"
                              onClick={() => openRename(g)}
                            >
                              {t('renameGroup')}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="state-layer h-7 rounded-lg px-2.5 text-xs font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1"
                              onClick={() => setResetTarget(g)}
                            >
                              {t('resetToken')}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="state-layer h-7 rounded-lg px-2.5 text-xs font-500 border border-md-error-container text-destructive hover:bg-md-error-container/30 focus-visible:ring-2 focus-visible:ring-md-error focus-visible:ring-offset-1"
                              onClick={() => setDeleteTarget(g)}
                            >
                              {tCommon('delete')}
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          description={t('createGroupDescription')}
          className="rounded-2xl elevation-3 bg-md-surface-container-low border"
        >
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-600">{t('createGroup')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor={createNameId} className="text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('groupName')}</Label>
              <Input
                id={createNameId}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t('groupNamePlaceholder')}
                onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
                autoFocus
                aria-required="true"
                aria-invalid={createError ? true : undefined}
                aria-describedby={createError ? createErrorId : undefined}
                className="rounded-lg border bg-md-surface-container-high focus-visible:ring-2 focus-visible:ring-md-primary"
              />
            </div>
            {createError && (
              <div id={createErrorId} role="alert" className="flex items-center gap-2 rounded-xl border border-md-error-container bg-md-error-container px-3 py-2">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-md-error shrink-0" />
                <p className="text-sm text-md-on-error-container">{createError}</p>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              className="state-layer rounded-lg px-4 text-sm font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={() => setCreateOpen(false)}
            >
              {tCommon('cancel')}
            </Button>
            <Button
              loading={creating}
              className="state-layer ripple rounded-lg px-4 text-sm font-500 bg-md-primary text-md-on-primary elevation-1 focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={handleCreate}
              disabled={!newName.trim()}
            >
              {creating ? t('creating') : t('createGroup')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!renameTarget}
        onOpenChange={(open) => {
          if (!open && !renaming) {
            setRenameTarget(null);
            setRenameError('');
          }
        }}
      >
        <DialogContent
          description={t('renameGroupDescription')}
          className="rounded-2xl elevation-3 bg-md-surface-container-low border"
        >
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-600">{t('renameGroup')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor={renameNameId} className="text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('groupName')}</Label>
              <Input
                id={renameNameId}
                value={renameName}
                onChange={(e) => setRenameName(e.target.value)}
                placeholder={t('groupNamePlaceholder')}
                onKeyDown={(e) => e.key === 'Enter' && handleRename()}
                autoFocus
                aria-required="true"
                aria-invalid={renameError ? true : undefined}
                aria-describedby={renameError ? renameErrorId : undefined}
                className="rounded-lg border bg-md-surface-container-high focus-visible:ring-2 focus-visible:ring-md-primary"
              />
            </div>
            {renameError && (
              <div id={renameErrorId} role="alert" className="flex items-center gap-2 rounded-xl border border-md-error-container bg-md-error-container px-3 py-2">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-md-error shrink-0" />
                <p className="text-sm text-md-on-error-container">{renameError}</p>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              className="state-layer rounded-lg px-4 text-sm font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={() => { setRenameTarget(null); setRenameError(''); }}
            >
              {tCommon('cancel')}
            </Button>
            <Button
              loading={renaming}
              className="state-layer ripple rounded-lg px-4 text-sm font-500 bg-md-primary text-md-on-primary elevation-1 focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={handleRename}
              disabled={!renameName.trim()}
            >
              {renaming ? tCommon('saving') : t('renameGroup')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editGroup} onOpenChange={(open) => { if (!open) setEditGroup(null); }}>
        <DialogContent
          description={t('editGroupNodesDescription')}
          size="lg"
          className="rounded-2xl elevation-3 bg-md-surface-container-low border"
        >
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-600">
              {t('editGroupNodes')}{editGroup ? `：${editGroup.name}` : ''}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label htmlFor={editSearchId} className="sr-only">{t('searchNodes')}</Label>
            <Input
              id={editSearchId}
              value={nodeSearch}
              onChange={(e) => setNodeSearch(e.target.value)}
              placeholder={t('searchNodes')}
              autoFocus
              disabled={nodesLoading}
              className="rounded-lg border bg-md-surface-container-high focus-visible:ring-2 focus-visible:ring-md-primary"
            />
            <div className="max-h-72 overflow-y-auto space-y-0.5 rounded-xl border bg-md-surface-container p-2">
              {nodesLoading ? (
                <div role="status" aria-busy="true" className="flex items-center justify-center py-8">
                  <div className="flex flex-col items-center gap-3">
                    <div className="relative h-8 w-8">
                      <svg
                        aria-hidden="true"
                        className="h-8 w-8 animate-spin"
                        viewBox="0 0 40 40"
                        fill="none"
                        style={{ animationDuration: '1.2s', animationTimingFunction: 'var(--ease-standard)' }}
                      >
                        <circle cx="20" cy="20" r="16" stroke="hsl(var(--md-outline-variant))" strokeWidth="4" />
                        <circle cx="20" cy="20" r="16" stroke="hsl(var(--md-primary))" strokeWidth="4" strokeLinecap="round" strokeDasharray="60 40" strokeDashoffset="0" />
                      </svg>
                    </div>
                    <p className="text-sm text-muted-foreground">{tCommon('loading')}</p>
                  </div>
                </div>
              ) : nodesLoadError ? (
                <div className="flex flex-col items-center gap-3 px-2 py-6">
                  <p className="text-sm text-md-on-error-container text-center">{nodesLoadError}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="state-layer h-7 rounded-lg px-3 text-xs font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-1"
                    onClick={() => editGroup && openEditNodes(editGroup)}
                  >
                    {tCommon('retry')}
                  </Button>
                </div>
              ) : filteredNodes.length === 0 && filteredRelays.length === 0 ? (
                <p className="text-sm text-muted-foreground px-2 py-3 text-center">{tNodes('noMatchingNodes')}</p>
              ) : (
                <>
                  {filteredNodes.map((n, i) => {
                    const mac = n.mac ?? '';
                    const checked = selectedKeys.has(mac);
                    const cbId = `node-cb-${mac.replace(/[^a-zA-Z0-9]/g, '-')}`;
                    return (
                      <label
                        key={mac}
                        htmlFor={cbId}
                        className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover-state animate-slide-up"
                        style={{ animationDelay: `${i * 20}ms` }}
                      >
                        <Checkbox
                          id={cbId}
                          checked={checked}
                          onCheckedChange={() => toggleKey(mac)}
                        />
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-500 text-foreground truncate">
                            {n.hostname}
                          </span>
                          {nodeLocation(n, locale) && (
                            <span className="text-xs text-muted-foreground">{nodeLocation(n, locale)}</span>
                          )}
                        </div>
                      </label>
                    );
                  })}
                  {filteredRelays.map((r, i) => {
                    const key = `relay:${r.id}`;
                    const checked = selectedKeys.has(key);
                    const cbId = `relay-cb-${r.id}`;
                    return (
                      <label
                        key={key}
                        htmlFor={cbId}
                        className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover-state animate-slide-up"
                        style={{ animationDelay: `${(filteredNodes.length + i) * 20}ms` }}
                      >
                        <Checkbox
                          id={cbId}
                          checked={checked}
                          onCheckedChange={() => toggleKey(key)}
                        />
                        <div className="flex flex-col min-w-0 flex-1">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="text-sm font-500 text-foreground truncate">
                              {r.name}
                            </span>
                            <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-500 bg-md-tertiary-container text-md-on-tertiary-container">
                              {t('relayNodes')}
                            </span>
                          </span>
                          <span className="text-xs text-muted-foreground truncate">
                            {r.server}:{r.port} · {r.enabled ? tNodes('filterEnabled') : tNodes('filterDisabled')}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </>
              )}
            </div>
            {saveNodesError && (
              <div role="alert" className="flex items-center gap-2 rounded-xl border border-md-error-container bg-md-error-container px-3 py-2">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-md-error shrink-0" />
                <p className="text-sm text-md-on-error-container">{saveNodesError}</p>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              className="state-layer rounded-lg px-4 text-sm font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={() => setEditGroup(null)}
            >
              {tCommon('cancel')}
            </Button>
            <Button
              loading={savingNodes}
              disabled={nodesLoading || !!nodesLoadError}
              className="state-layer ripple rounded-lg px-4 text-sm font-500 bg-md-primary text-md-on-primary elevation-1 focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={handleSaveNodes}
            >
              {savingNodes ? tCommon('saving') : tCommon('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open && !deleting) setDeleteTarget(null); }}>
        <AlertDialogContent pending={deleting}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('groupDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('groupDeleteConfirm', { name: deleteTarget?.name ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              destructive
              loading={deleting}
              loadingLabel={tCommon('saving')}
              onClick={(e) => { e.preventDefault(); confirmDelete(); }}
            >
              {tCommon('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!resetTarget} onOpenChange={(open) => { if (!open && !resetting) setResetTarget(null); }}>
        <AlertDialogContent pending={resetting}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('resetTokenTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('resetTokenConfirm')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resetting}>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              destructive
              loading={resetting}
              loadingLabel={tCommon('saving')}
              onClick={(e) => { e.preventDefault(); confirmResetToken(); }}
            >
              {t('resetToken')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={relayDialogOpen} onOpenChange={setRelayDialogOpen}>
        <DialogContent
          description={t('relayNodeDialogDescription')}
          size="lg"
          className="rounded-2xl elevation-3 bg-md-surface-container-low border"
        >
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-600">
              {editingRelay ? t('editRelayNode') : t('createRelayNode')}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-2">
              <Label htmlFor={relayURLId} className="text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('relayNodeURL')}</Label>
              <Input
                id={relayURLId}
                value={relayForm.url}
                onChange={(e) => handleRelayURLChange(e.target.value)}
                placeholder={t('relayNodeURLPlaceholder')}
                aria-invalid={relayURLInvalid ? true : undefined}
                className="rounded-lg border bg-md-surface-container-high focus-visible:ring-2 focus-visible:ring-md-primary"
              />
              {relayURLInvalid && (
                <p role="alert" className="text-xs text-md-error">{t('relayNodeURLInvalid')}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor={relayNameId} className="text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('relayNodeName')}</Label>
              <Input
                id={relayNameId}
                value={relayForm.name}
                onChange={(e) => setRelayForm((prev) => ({ ...prev, name: e.target.value }))}
                placeholder={t('relayNodeNamePlaceholder')}
                className="rounded-lg border bg-md-surface-container-high focus-visible:ring-2 focus-visible:ring-md-primary"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor={relayUUIDId} className="text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('relayNodeUUID')}</Label>
                <Input
                  id={relayUUIDId}
                  value={relayForm.uuid}
                  onChange={(e) => setRelayForm((prev) => ({ ...prev, uuid: e.target.value }))}
                  className="rounded-lg border bg-md-surface-container-high font-mono text-xs focus-visible:ring-2 focus-visible:ring-md-primary"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={relayServerId} className="text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('relayNodeServer')}</Label>
                <Input
                  id={relayServerId}
                  value={relayForm.server}
                  onChange={(e) => setRelayForm((prev) => ({ ...prev, server: e.target.value }))}
                  className="rounded-lg border bg-md-surface-container-high font-mono text-xs focus-visible:ring-2 focus-visible:ring-md-primary"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={relayPortId} className="text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('relayNodePort')}</Label>
                <Input
                  id={relayPortId}
                  type="number"
                  value={relayForm.port}
                  onChange={(e) => setRelayForm((prev) => ({ ...prev, port: e.target.value }))}
                  className="rounded-lg border bg-md-surface-container-high font-mono text-xs focus-visible:ring-2 focus-visible:ring-md-primary"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={relaySNIId} className="text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('relayNodeSNI')}</Label>
                <Input
                  id={relaySNIId}
                  value={relayForm.sni}
                  onChange={(e) => setRelayForm((prev) => ({ ...prev, sni: e.target.value }))}
                  className="rounded-lg border bg-md-surface-container-high font-mono text-xs focus-visible:ring-2 focus-visible:ring-md-primary"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={relayHostId} className="text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('relayNodeHost')}</Label>
                <Input
                  id={relayHostId}
                  value={relayForm.host}
                  onChange={(e) => setRelayForm((prev) => ({ ...prev, host: e.target.value }))}
                  className="rounded-lg border bg-md-surface-container-high font-mono text-xs focus-visible:ring-2 focus-visible:ring-md-primary"
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor={relayPathId} className="text-xs font-500 text-muted-foreground uppercase tracking-wide">{t('relayNodePath')}</Label>
                <Input
                  id={relayPathId}
                  value={relayForm.path}
                  onChange={(e) => setRelayForm((prev) => ({ ...prev, path: e.target.value }))}
                  className="rounded-lg border bg-md-surface-container-high font-mono text-xs focus-visible:ring-2 focus-visible:ring-md-primary"
                />
              </div>
            </div>
            <label htmlFor={relayEnabledId} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                id={relayEnabledId}
                checked={relayForm.enabled}
                onCheckedChange={(checked) => setRelayForm((prev) => ({ ...prev, enabled: checked === true }))}
              />
              <span>{t('relayNodeEnabled')}</span>
            </label>
            {relaySaveError && (
              <div id={relaySaveErrorId} role="alert" className="flex items-center gap-2 rounded-xl border border-md-error-container bg-md-error-container px-3 py-2">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-md-error shrink-0" />
                <p className="text-sm text-md-on-error-container">{relaySaveError}</p>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              className="state-layer rounded-lg px-4 text-sm font-500 border focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={() => setRelayDialogOpen(false)}
            >
              {tCommon('cancel')}
            </Button>
            <Button
              loading={savingRelay}
              className="state-layer ripple rounded-lg px-4 text-sm font-500 bg-md-primary text-md-on-primary elevation-1 focus-visible:ring-2 focus-visible:ring-md-primary focus-visible:ring-offset-2"
              onClick={handleSaveRelay}
              disabled={!relayForm.name.trim() || !relayForm.uuid.trim() || !relayForm.server.trim()}
            >
              {savingRelay ? tCommon('saving') : tCommon('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteRelayTarget} onOpenChange={(open) => { if (!open && !deletingRelay) setDeleteRelayTarget(null); }}>
        <AlertDialogContent pending={deletingRelay}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('relayNodeDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('relayNodeDeleteConfirm', { name: deleteRelayTarget?.name ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingRelay}>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              destructive
              loading={deletingRelay}
              loadingLabel={tCommon('saving')}
              onClick={(e) => { e.preventDefault(); confirmDeleteRelay(); }}
            >
              {tCommon('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={resetRelayTokenOpen} onOpenChange={(open) => { if (!open && !resettingRelayToken) setResetRelayTokenOpen(false); }}>
        <AlertDialogContent pending={resettingRelayToken}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('resetRelayTokenTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('resetRelayTokenConfirm')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resettingRelayToken}>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              destructive
              loading={resettingRelayToken}
              loadingLabel={tCommon('saving')}
              onClick={(e) => { e.preventDefault(); confirmResetRelayToken(); }}
            >
              {t('resetRelayToken')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}
