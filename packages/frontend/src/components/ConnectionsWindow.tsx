/**
 * Multiplayer window (Phase 5 multiplayer; code name ConnectionsWindow).
 * Layout (top → bottom, UX bundle B4):
 *   - the device code (only on the computer running vspark)
 *   - a plain status line with the Share… button (shares the selection, or
 *     the active scene)
 *   - your display name (per project)
 *   - incoming connection prompts (only while there are any)
 *   - "Pair with someone" (create/copy a code, join); opens on its own while
 *     there are no contacts
 *   - Contacts: online people first (Disconnect, version warning, what they
 *     share with you), then offline ones (Connect; unpair with confirm)
 *   - "Shared by you" (unshare, sounds per person)
 *   - Advanced: the direct mesh and rendezvous status
 *
 * Live updates arrive via the mp_* WS messages → connectionsStore; this
 * component drives the REST actions. See dev-notes/plans/multiplayer-phase5.md.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Clapperboard, Package, Users, X } from 'lucide-react';
import { useConnectionsStore } from '../store/connectionsStore';
import { useProjectStore } from '../store/projectStore';
import { useSelectionStore } from '../store/selectionStore';
import { useWindowsStore } from '../store/windowsStore';
import { HelpButton } from '../help/HelpButton';
import { FloatingWindow } from './FloatingWindow';
import { FoldHeader, FoldSection } from './FoldHeader';
import { CopyButton } from './CopyButton';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { useShareWithItems, type ShareTarget } from './editor/useShareWith';
import { useConfirm } from './DialogProvider';
import { useSceneNodes, useScenes } from '../mesh/nodes';
import { remoteRefOf } from '@vspark/shared/models';
import {
  getConnectionIdentity,
  getConnectionStatus,
  getConnectionPeers,
  getConnectionDisplayName,
  setConnectionDisplayName,
  pairCreate,
  pairJoin,
  peerConnect,
  peerDisconnect,
  peerAccept,
  peerReject,
  peerRemove,
  peerUnsubscribe,
  getSharedByMe,
  setCollabShareSounds,
  unshareAllObject,
  getCollabScenes,
  type ConnectionPeer,
  type SharedByMe,
} from '../api/client';
import {
  removeProjection as removeSharedProjection,
  findContainer,
  REMOTE_OBJECT_KIND,
} from '../sync/sharedProjection';
import { unsubscribeDirect } from '../sync/shareDirect';
import { offerKind, useOffers, type ShareDoc } from '../mesh/shares';
import {
  commitNodeCreate,
  commitNodeDelete,
  commitSceneMount,
} from '../mesh/writes';
import { useFold } from '../lib/folds';

const C = {
  bg: '#181818',
  panel: '#222',
  card: '#1e1e1e',
  border: '#333',
  text: '#ccc',
  dim: '#888',
  green: '#4ade80',
  red: '#ef4444',
  blue: '#60a5fa',
};

const S = {
  section: {
    fontSize: 10,
    fontWeight: 700,
    color: C.dim,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    margin: '10px 0 4px',
  } as React.CSSProperties,
  btn: (
    kind: 'default' | 'primary' | 'danger' = 'default'
  ): React.CSSProperties => ({
    padding: '3px 9px',
    borderRadius: 4,
    border: `1px solid ${kind === 'primary' ? '#2563eb' : kind === 'danger' ? '#7f1d1d' : '#3a3a3a'}`,
    background:
      kind === 'primary'
        ? '#1e3a8a'
        : kind === 'danger'
          ? '#3a1414'
          : '#2a2a2a',
    color: kind === 'danger' ? '#fca5a5' : C.text,
    cursor: 'pointer',
    fontSize: 11,
    fontWeight: 600,
  }),
  input: {
    background: '#111',
    border: `1px solid ${C.border}`,
    borderRadius: 4,
    color: C.text,
    padding: '4px 6px',
    fontSize: 12,
    width: '100%',
  } as React.CSSProperties,
  row: { display: 'flex', alignItems: 'center', gap: 6 } as React.CSSProperties,
  /** A small fold toggle inside a contact card ("Shared with you"). */
  subFold: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    background: 'none',
    border: 'none',
    padding: 0,
    color: C.dim,
    font: 'inherit',
    fontSize: 11,
    cursor: 'pointer',
  } as React.CSSProperties,
  /** The body of a fold section of the window. */
  sectionBody: { padding: '2px 12px 10px' } as React.CSSProperties,
  dot: (on: boolean): React.CSSProperties => ({
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: on ? C.green : C.dim,
    flexShrink: 0,
  }),
  /** An offline contact's dot: hollow. */
  hollowDot: {
    width: 8,
    height: 8,
    borderRadius: '50%',
    border: `1.5px solid ${C.dim}`,
    boxSizing: 'border-box',
    flexShrink: 0,
  } as React.CSSProperties,
  card: {
    background: C.card,
    border: `1px solid ${C.border}`,
    borderRadius: 6,
    padding: '6px 8px',
    marginBottom: 6,
  } as React.CSSProperties,
};

/** A connected member with a collapsible "shared by them" sub-section listing
 *  what they share with our server (the mesh's share documents): a scene is
 *  mounted into the open project, an object placed into / removed from the
 *  active scene. Each is an ordinary, undoable document write of ours. */
function ConnectedMember({
  peer,
  onDisconnect,
  busy,
}: {
  peer: ConnectionPeer;
  onDisconnect: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation('connections');
  const [open, setOpen] = useFold(`connections.member:${peer.peerId}`, false);
  const sharedId = useId();
  const offers = useOffers(peer.peerId);
  const setSubscribed = useConnectionsStore((s) => s.setSubscribed);
  const activeSceneId = useProjectStore((s) => s.activeSceneId);
  const projectId = useProjectStore((s) => s.projectId);
  const setActiveScene = useProjectStore((s) => s.setActiveScene);
  // A placed object's container is a mount of ours, so it goes into a scene
  // of ours: a mounted scene's content is its author's (*inferred*, phase 5).
  const scenes = useScenes();
  const activeIsMount = !!scenes.find((s) => s.id === activeSceneId)?.mount;
  // Placed objects of this peer in the open project, read from the documents
  // so the buttons follow undo.
  const nodes = useSceneNodes();
  const placedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const n of nodes) {
      if (n.kind !== REMOTE_OBJECT_KIND) continue;
      const ref = remoteRefOf(n as unknown as Record<string, unknown>);
      if (ref?.ownerPeerId === peer.peerId) ids.add(ref.remoteObjectId);
    }
    return ids;
  }, [nodes, peer.peerId]);
  const [actBusy, setActBusy] = useState(false);

  // A mount: a scene of our project that shows the shared scene. Our server
  // subscribes to it while a mount exists; its content arrives from the
  // author.
  const mount = (share: ShareDoc) => {
    if (!projectId) return;
    setActiveScene(commitSceneMount(share));
  };

  const place = (share: ShareDoc) =>
    void (async () => {
      const objectId = share.root.id;
      if (
        !activeSceneId ||
        activeIsMount ||
        findContainer(peer.peerId, objectId)
      )
        return;
      setActBusy(true);
      try {
        // Place an opaque, editable container the receiver owns: a mount of
        // the shared object, which projects under it. Streams and assets are
        // subscribed by useSharedSubscriptions once the container exists.
        const name = share.offer?.name ?? '';
        await commitNodeCreate(activeSceneId, {
          name: name || t('shared.placedName'),
          kind: REMOTE_OBJECT_KIND,
          parentId: null,
          components: {
            remoteRef: {
              ownerPeerId: peer.peerId,
              remoteObjectId: objectId,
              name,
            },
          },
        });
      } catch {
        /* refused: reported by the write */
      } finally {
        setActBusy(false);
      }
    })();
  const remove = (objectId: string) =>
    void (async () => {
      setActBusy(true);
      try {
        // The legacy stream/asset subscription (W7) goes over both paths —
        // the owner ignores an unsubscribe for a subscription it doesn't
        // hold. The document subscription ends with the last container.
        unsubscribeDirect(peer.peerId, objectId);
        await peerUnsubscribe(peer.peerId, objectId).catch(() => {});
        removeSharedProjection(peer.peerId, objectId);
        const container = findContainer(peer.peerId, objectId);
        if (container) await commitNodeDelete(container.id);
        setSubscribed(peer.peerId, objectId, false);
      } finally {
        setActBusy(false);
      }
    })();

  return (
    <div className="vs-contact-row" style={S.card}>
      <div style={S.row}>
        <span style={S.dot(true)} />
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {peer.displayName || peer.peerId.slice(0, 12)}
          <span style={{ color: C.dim }}> · {t('contacts.online')}</span>
        </span>
        <button
          className="vs-contact-disconnect"
          style={S.btn()}
          disabled={busy}
          onClick={onDisconnect}
        >
          {t('contacts.disconnect')}
        </button>
      </div>
      {peer.incompatible && (
        <div
          className="vs-connections-version-mismatch"
          role="status"
          style={{ ...S.row, marginTop: 4, color: '#fbbf24', fontSize: 11 }}
        >
          <span style={{ flex: 1 }}>{t('connected.versionMismatch')}</span>
          <HelpButton
            topic="multiplayer"
            anchor="versions"
            tip={t('connected.versionMismatchHelp')}
            size={12}
          />
        </div>
      )}
      <div style={{ ...S.row, marginTop: 4, fontSize: 11 }}>
        <button
          type="button"
          className="vs-connections-member-shared"
          aria-expanded={open}
          aria-controls={open ? sharedId : undefined}
          onClick={() => setOpen((o) => !o)}
          style={S.subFold}
        >
          <span style={{ width: 8 }} aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
          {t('shared.label')} {offers.length > 0 && `(${offers.length})`}
        </button>
        <HelpButton
          topic="multiplayer"
          anchor="sharing"
          tip={t('shared.helpTip')}
          size={12}
        />
      </div>
      {open && (
        <div id={sharedId} style={{ paddingLeft: 14, paddingTop: 2 }}>
          {offers.length === 0 && (
            <div style={{ color: C.dim, fontSize: 11, padding: '2px 0' }}>
              {t('shared.empty')}
            </div>
          )}
          {offers.map((o) => {
            const objectId = o.root.id;
            const label = o.offer?.name || objectId.slice(0, 10);
            // A scene offer is collaborative (editable on both servers) —
            // mount it into our project rather than "placing" a read-only
            // projection. Object offers keep the place/remove flow.
            if (offerKind(o) === 'scene') {
              return (
                <div
                  key={o.id}
                  style={{ ...S.row, marginBottom: 4, fontSize: 11 }}
                >
                  <span
                    style={{
                      flex: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    <Clapperboard
                      size={13}
                      style={{ verticalAlign: '-2px', marginRight: 4 }}
                    />
                    {label}
                  </span>
                  <button
                    className="vs-share-mount"
                    style={S.btn('primary')}
                    disabled={!projectId}
                    onClick={() => mount(o)}
                    title={t('collab.mountHint')}
                  >
                    {t('collab.mount')}
                  </button>
                  <HelpButton
                    topic="multiplayer"
                    anchor="mounted-scenes"
                    tip={t('collab.helpTip')}
                    size={12}
                  />
                </div>
              );
            }
            const placed = placedIds.has(objectId);
            return (
              <div
                key={o.id}
                style={{ ...S.row, marginBottom: 4, fontSize: 11 }}
              >
                <span
                  style={{
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {label}
                </span>
                {placed ? (
                  <button
                    className="vs-share-remove"
                    style={S.btn()}
                    disabled={actBusy}
                    onClick={() => remove(objectId)}
                  >
                    {t('shared.remove')}
                  </button>
                ) : (
                  <button
                    className="vs-share-place"
                    style={S.btn('primary')}
                    disabled={actBusy || !activeSceneId || activeIsMount}
                    title={
                      activeIsMount ? t('shared.placeInMountHint') : undefined
                    }
                    onClick={() => place(o)}
                  >
                    {t('shared.place')}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Objects/scenes this server shares with others, each with an unshare
 *  button: a fold section of the window, open by default. */
function SharedByYou() {
  const { t } = useTranslation('connections');
  const revision = useConnectionsStore((s) => s.revision);
  const nameById = useConnectionsStore((s) => s.nameById);
  const setSharingScenes = useConnectionsStore((s) => s.setSharingScenes);
  const [shares, setShares] = useState<SharedByMe[]>([]);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const refresh = useCallback(() => {
    void getSharedByMe()
      .then(setShares)
      .catch(() => {});
  }, []);
  useEffect(refresh, [refresh, revision]);

  // Per collab link: whether this project's sounds also play for that peer.
  // Server state: the checkbox shows what the server holds after the write.
  const toggleSounds = (sceneId: string, peerId: string, on: boolean) =>
    void (async () => {
      setBusy(true);
      try {
        await setCollabShareSounds(sceneId, peerId, on);
        refresh();
      } catch {
        /* the list shows what holds */
      } finally {
        setBusy(false);
      }
    })();

  const unshare = (share: SharedByMe) =>
    void (async () => {
      // Everyone it's shared with loses it at once: name them first.
      const ok = await confirm({
        title: t('sharedByYou.confirmTitle'),
        message: t(
          share.shareKind === 'scene'
            ? 'sharedByYou.confirmScene'
            : 'sharedByYou.confirmObject',
          {
            name: share.name,
            who: share.grantees
              .map((g) => nameById[g] || g.slice(0, 6))
              .join(', '),
          }
        ),
        confirmLabel: t('sharedByYou.unshare'),
        danger: true,
      });
      if (!ok) return;
      const objectId = share.objectId;
      setBusy(true);
      try {
        await unshareAllObject(objectId);
        refresh();
        void getCollabScenes()
          .then(setSharingScenes)
          .catch(() => {});
      } finally {
        setBusy(false);
      }
    })();

  return (
    <FoldSection
      fold="connections.sharedByYou"
      defaultOpen
      title={t('sharedByYou.label')}
      count={shares.length}
      className="vs-connections-section-shared-by-you"
      help={
        shares.some((s) => s.shareKind === 'scene') && (
          <HelpButton
            topic="multiplayer"
            anchor="shared-sounds"
            tip={t('sharedByYou.soundsTip')}
            size={12}
          />
        )
      }
    >
      <div style={S.sectionBody}>
        {shares.length === 0 && (
          <div style={{ color: C.dim, fontSize: 11, padding: '2px 0' }}>
            {t('sharedByYou.empty')}
          </div>
        )}
        {shares.map((s) => (
          <Fragment key={s.objectId}>
            <div style={{ ...S.row, marginBottom: 4, fontSize: 11 }}>
              <span
                style={{
                  flex: 1,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                title={s.grantees
                  .map((g) => nameById[g] || g.slice(0, 8))
                  .join(', ')}
              >
                {s.shareKind === 'scene' ? (
                  <Clapperboard
                    size={13}
                    style={{ verticalAlign: '-2px', marginRight: 4 }}
                  />
                ) : (
                  <Package
                    size={13}
                    style={{ verticalAlign: '-2px', marginRight: 4 }}
                  />
                )}
                {s.name}
                <span style={{ color: C.dim }}>
                  {' → '}
                  {s.grantees
                    .map((g) => nameById[g] || g.slice(0, 6))
                    .join(', ')}
                </span>
              </span>
              <button
                className="vs-share-unshare"
                style={S.btn('danger')}
                disabled={busy}
                onClick={() => unshare(s)}
              >
                {t('sharedByYou.unshare')}
              </button>
            </div>
            {s.shareKind === 'scene' &&
              s.grantees.map((g) => (
                <label
                  key={g}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    color: C.dim,
                    padding: '0 0 4px 18px',
                  }}
                >
                  <input
                    type="checkbox"
                    className="vs-collab-share-sounds"
                    checked={s.soundsFor?.includes(g) ?? false}
                    disabled={busy}
                    onChange={(e) =>
                      toggleSounds(s.objectId, g, e.target.checked)
                    }
                  />
                  {t('sharedByYou.sounds', {
                    name: nameById[g] || g.slice(0, 8),
                  })}
                </label>
              ))}
          </Fragment>
        ))}
      </div>
    </FoldSection>
  );
}

/** The plain text for the rendezvous status, and its dot colour. */
function statusLine(status: string): { key: string; color: string } {
  if (status === 'ready') return { key: 'statusLine.ready', color: C.green };
  if (status === 'connecting')
    return { key: 'statusLine.connecting', color: '#fbbf24' };
  return { key: 'statusLine.offline', color: C.dim };
}

/** The translated text for a pairing error: the rendezvous codes vspark
 *  knows get a sentence, anything else shows as it came. */
export function pairingErrorText(
  e: unknown,
  t: (key: string) => string
): string {
  const msg = e instanceof Error ? e.message : String(e);
  const code = /pair_join failed: (\w+)/.exec(msg)?.[1];
  if (code === 'pair_invalid' || code === 'pair_creator_offline')
    return t(`pairingPeer.errors.${code}`);
  if (msg === 'multiplayer is not enabled')
    return t('pairingPeer.errors.disabled');
  return msg;
}

/** What the Share… button shares: the selected objects that are ours, or —
 *  with nothing selected — the active scene (not a mounted one: its content
 *  is its author's). `reason` says why there is nothing, for the tooltip. */
function useShareTargets(): {
  targets: ShareTarget[];
  label: string;
  reason: string | null;
} {
  const { t } = useTranslation('connections');
  const selection = useSelectionStore((s) => s.selections.scene_node);
  const selectedNodeId = useSelectionStore((s) => s.selectedNodeId);
  const activeSceneId = useProjectStore((s) => s.activeSceneId);
  const nodes = useSceneNodes();
  const scenes = useScenes();
  return useMemo(() => {
    const ids = selection?.ids.length
      ? selection.ids
      : selectedNodeId
        ? [selectedNodeId]
        : [];
    if (ids.length > 0) {
      // As in the tree's menu: projected remote objects and placed
      // containers stay their owner's.
      const ours = ids
        .map((id) => nodes.find((n) => n.id === id))
        .filter(
          (n): n is NonNullable<typeof n> =>
            !!n && !n.remote && n.kind !== REMOTE_OBJECT_KIND
        );
      if (ours.length === 0)
        return { targets: [], label: '', reason: t('share.notShareable') };
      return {
        targets: ours.map((n) => ({ id: n.id, kind: 'object' as const })),
        label:
          ours.length === 1
            ? t('share.one', { name: ours[0].name })
            : t('share.many', { count: ours.length }),
        reason: null,
      };
    }
    const scene = scenes.find((x) => x.id === activeSceneId);
    if (!scene || scene.mount)
      return { targets: [], label: '', reason: t('share.nothing') };
    return {
      targets: [{ id: scene.id, kind: 'scene' as const }],
      label: t('share.scene', { name: scene.name }),
      reason: null,
    };
  }, [selection, selectedNodeId, activeSceneId, nodes, scenes, t]);
}

/** Share… — the tree's "Share with" picker for the current selection (or
 *  the active scene), opened below the button. */
function ShareButton() {
  const { t } = useTranslation('connections');
  const connectedIds = useConnectionsStore((s) => s.connectedIds);
  const { targets, label, reason } = useShareTargets();
  const ref = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const items = useShareWithItems(targets, at != null);
  const blocked = connectedIds.length === 0 ? t('share.nobody') : reason;

  const menu: ContextMenuItem[] = [
    { kind: 'item', label, disabled: true, onClick: () => {} },
    { kind: 'divider' },
    ...items,
  ];
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="vs-connections-share"
        style={S.btn()}
        disabled={!!blocked}
        title={blocked ?? label}
        aria-haspopup="menu"
        aria-expanded={at != null}
        // The open menu closes on any mousedown outside it; keep this button
        // out of that so its click closes the menu instead of reopening it.
        onMouseDown={(e) => {
          if (at) e.stopPropagation();
        }}
        onClick={() => {
          if (at) return setAt(null);
          const r = ref.current?.getBoundingClientRect();
          if (r) setAt({ x: r.left, y: r.bottom + 2 });
        }}
      >
        {t('share.button')}
      </button>
      {at && targets.length > 0 && (
        <ContextMenu
          x={at.x}
          y={at.y}
          items={menu}
          onClose={() => setAt(null)}
          className="vs-connections-share-menu"
          minWidth={220}
        />
      )}
    </>
  );
}

/** "Pair with someone": create a code to send, or join someone's code. It
 *  opens on its own while there are no contacts at all, without writing that
 *  to the remembered fold; once someone folds it, it follows the fold. */
function PairingSection({ noContacts }: { noContacts: boolean }) {
  const { t } = useTranslation('connections');
  const [stored, setStored] = useFold('connections.pairing', false);
  const [dismissed, setDismissed] = useState(false);
  // Once the person has started pairing here (created or entered a code), the
  // section stays open even though the pairing itself adds a contact and so
  // ends `noContacts`: otherwise the code or the "Paired with" confirmation
  // would vanish the moment the peer list refetches. Latched on interaction,
  // not on `noContacts`, because the list starts empty before its first fetch.
  const [engaged, setEngaged] = useState(false);
  const open = stored || ((noContacts || engaged) && !dismissed);
  const bodyId = useId();

  const [code, setCode] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [paired, setPaired] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setEngaged(true);
    setBusy(true);
    setErr(null);
    setPaired(null);
    try {
      await fn();
    } catch (e) {
      setErr(pairingErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <FoldHeader
        title={t('pairingPeer.label')}
        open={open}
        onToggle={() => {
          if (open) {
            setStored(false);
            setDismissed(true);
          } else setStored(true);
        }}
        controls={open ? bodyId : undefined}
        className="vs-connections-section-pairing"
        help={
          <HelpButton
            topic="multiplayer"
            anchor="pairing"
            tip={t('help.tip')}
            size={12}
          />
        }
      />
      {open && (
        <div id={bodyId} style={S.sectionBody}>
          <div style={{ color: C.dim, fontSize: 11, marginBottom: 8 }}>
            {t('pairingPeer.intro')}
          </div>
          <div style={{ ...S.row, marginBottom: 6 }}>
            <button
              className="vs-connections-pair-create"
              style={S.btn('primary')}
              disabled={busy}
              onClick={() =>
                run(async () => setCode((await pairCreate()).code))
              }
            >
              {t('pairingPeer.create')}
            </button>
            {code && (
              <>
                <code
                  className="vs-connections-pair-code"
                  style={{
                    flex: 1,
                    letterSpacing: 2,
                    color: C.green,
                    fontSize: 14,
                    textAlign: 'center',
                  }}
                >
                  {code}
                </code>
                <CopyButton
                  text={code}
                  className="vs-connections-pair-copy"
                  label={t('pairingPeer.copyCode')}
                  title={t('pairingPeer.copyCodeTip')}
                  style={S.btn()}
                />
              </>
            )}
          </div>
          <div style={S.row}>
            <input
              className="vs-connections-pair-input"
              style={S.input}
              placeholder={t('pairingPeer.codePlaceholder')}
              aria-label={t('pairingPeer.codePlaceholder')}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            />
            <button
              className="vs-connections-pair-join"
              style={S.btn()}
              disabled={busy || !joinCode.trim()}
              onClick={() =>
                run(async () => {
                  const peer = await pairJoin(joinCode.trim());
                  setJoinCode('');
                  setPaired(peer.displayName || peer.peerId.slice(0, 12));
                })
              }
            >
              {t('pairingPeer.join')}
            </button>
          </div>
          {paired && (
            <div
              role="status"
              style={{ color: C.green, fontSize: 12, marginTop: 8 }}
            >
              {t('pairingPeer.paired', { name: paired })}
            </div>
          )}
          {err && (
            <div
              role="alert"
              className="vs-connections-pair-error"
              style={{ color: C.red, fontSize: 11, marginTop: 8 }}
            >
              {err}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** A saved contact that isn't connected: Connect, or ✕ then "Unpair?". */
function OfflineContact({
  peer,
  busy,
  confirming,
  onConnect,
  onAskRemove,
  onRemove,
}: {
  peer: ConnectionPeer;
  busy: boolean;
  confirming: boolean;
  onConnect: () => void;
  onAskRemove: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation('connections');
  return (
    <div className="vs-contact-row" style={{ ...S.card, ...S.row }}>
      <span style={S.hollowDot} />
      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {peer.displayName || peer.peerId.slice(0, 12)}
        <span style={{ color: C.dim }}> · {t('contacts.offline')}</span>
      </span>
      <button
        className="vs-contact-connect"
        style={S.btn('primary')}
        disabled={busy}
        onClick={onConnect}
      >
        {t('contacts.connect')}
      </button>
      {confirming ? (
        <button
          className="vs-contact-unpair-confirm"
          style={S.btn('danger')}
          disabled={busy}
          onClick={onRemove}
        >
          {t('contacts.confirmRemove')}
        </button>
      ) : (
        <button
          className="vs-contact-unpair"
          style={S.btn('danger')}
          disabled={busy}
          onClick={onAskRemove}
          title={t('contacts.remove')}
          aria-label={t('contacts.remove')}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

export function ConnectionsWindow({ visible }: { visible: boolean }) {
  const { t } = useTranslation('connections');
  const projectId = useProjectStore((s) => s.projectId);
  const setConnectionsModalOpen = useWindowsStore(
    (s) => s.setConnectionsModalOpen
  );

  const {
    enabled,
    status,
    peers,
    incoming,
    revision,
    meshConnected,
    setMeta,
    setPeers,
    removeIncoming,
  } = useConnectionsStore();

  const [name, setName] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Initial load: identity + status + my per-project display name.
  useEffect(() => {
    void (async () => {
      try {
        const [st, id] = await Promise.all([
          getConnectionStatus(),
          getConnectionIdentity().catch(() => null),
        ]);
        setMeta({
          enabled: st.enabled,
          status: st.status,
          identityPeerId: id?.peerId ?? st.peerId,
        });
      } catch {
        /* not enabled / offline */
      }
    })();
  }, [setMeta]);

  useEffect(() => {
    if (!projectId) return;
    void getConnectionDisplayName(projectId)
      .then((d) => setName(d.displayName))
      .catch(() => {});
  }, [projectId]);

  // Refetch the peer list on mount and whenever a WS event bumps the revision.
  useEffect(() => {
    if (!enabled) return;
    void getConnectionPeers()
      .then(setPeers)
      .catch(() => {});
  }, [enabled, revision, setPeers]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const saveName = () => {
    if (!projectId) return;
    void setConnectionDisplayName(projectId, name).catch(() => {});
  };

  if (!visible) return null;

  const line = statusLine(status);
  const meshColor = meshConnected.length > 0 ? C.green : C.dim;
  const rendezvousColor =
    status === 'ready' ? C.green : status === 'connecting' ? '#fbbf24' : C.dim;
  // One list: the people online first, then the offline contacts.
  const online = peers.filter((p) => p.connected);
  const offline = peers.filter((p) => !p.connected);

  return (
    <FloatingWindow
      id="connections"
      title={t('window.title')}
      icon={<Users size={14} style={{ flexShrink: 0 }} />}
      onClose={() => setConnectionsModalOpen(false)}
      help={{ topic: 'multiplayer', tip: t('help.tip') }}
      defaultPlace={() => ({ x: 80, y: 90 })}
      width={340}
      maxHeight="80vh"
      className="vs-connections-window"
      closeClassName="vs-connections-close"
      bodyStyle={{ background: C.bg, color: C.text }}
    >
      <div style={{ padding: '10px 12px 4px' }}>
        <DeviceCode />
        {!enabled && (
          <div style={{ color: C.dim, padding: '8px 0' }}>{t('disabled')}</div>
        )}

        {enabled && (
          <>
            {/* Status line + Share… */}
            <div
              className="vs-connections-status"
              role="status"
              style={{ ...S.row, gap: 8, marginBottom: 8 }}
            >
              <span style={{ ...S.dot(false), background: line.color }} />
              <span style={{ flex: 1 }}>{t(line.key)}</span>
              <ShareButton />
            </div>

            {/* Display name */}
            <div style={{ ...S.section, marginTop: 4 }}>{t('name.label')}</div>
            <input
              className="vs-connections-name"
              style={S.input}
              value={name}
              placeholder={t('name.placeholder')}
              aria-label={t('name.label')}
              maxLength={64}
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => e.key === 'Enter' && saveName()}
            />
          </>
        )}
      </div>

      {enabled && (
        <>
          {/* Incoming requests: only while there are any, not foldable. */}
          {incoming.length > 0 && (
            <div
              style={{
                padding: '6px 12px 8px',
                marginTop: 6,
                background: '#1a2a3a',
                borderTop: '1px solid #2a4060',
              }}
            >
              <div style={{ ...S.section, marginTop: 0, color: '#b8cdea' }}>
                {t('requests.label')}
              </div>
              {incoming.map((r) => (
                <div key={r.peerId} style={{ ...S.row, marginBottom: 4 }}>
                  <span style={{ flex: 1 }}>
                    {r.displayName || r.peerId.slice(0, 10)}
                  </span>
                  <button
                    className="vs-connections-request-accept"
                    style={S.btn('primary')}
                    onClick={() =>
                      run(async () => {
                        await peerAccept(r.peerId);
                        removeIncoming(r.peerId);
                      })
                    }
                  >
                    {t('requests.accept')}
                  </button>
                  <button
                    className="vs-connections-request-reject"
                    style={S.btn('danger')}
                    onClick={() =>
                      run(async () => {
                        await peerReject(r.peerId);
                        removeIncoming(r.peerId);
                      })
                    }
                  >
                    {t('requests.reject')}
                  </button>
                </div>
              ))}
            </div>
          )}

          <div style={{ height: 8 }} />
          <PairingSection noContacts={peers.length === 0} />

          <FoldSection
            fold="connections.contacts"
            defaultOpen
            title={t('contacts.label')}
            count={peers.length}
            className="vs-connections-section-contacts"
            help={
              <HelpButton
                topic="multiplayer"
                anchor="contacts"
                tip={t('help.tip')}
                size={12}
              />
            }
          >
            <div style={S.sectionBody}>
              {peers.length === 0 && (
                <div style={{ color: C.dim, padding: '2px 0' }}>
                  {t('contacts.empty')}
                </div>
              )}
              {online.map((p) => (
                <ConnectedMember
                  key={p.peerId}
                  peer={p}
                  busy={busy}
                  onDisconnect={() => run(() => peerDisconnect(p.peerId))}
                />
              ))}
              {offline.map((p) => (
                <OfflineContact
                  key={p.peerId}
                  peer={p}
                  busy={busy}
                  confirming={confirmRemove === p.peerId}
                  onConnect={() => run(() => peerConnect(p.peerId))}
                  onAskRemove={() => setConfirmRemove(p.peerId)}
                  onRemove={() =>
                    run(async () => {
                      await peerRemove(p.peerId);
                      setConfirmRemove(null);
                    })
                  }
                />
              ))}
            </div>
          </FoldSection>

          {/* Objects/scenes I share with others (+ unshare) */}
          <SharedByYou />

          {/* Direct mesh + rendezvous status, for troubleshooting. */}
          <FoldSection
            fold="connections.advanced"
            title={t('advanced.label')}
            className="vs-connections-section-advanced"
          >
            <div
              style={{
                ...S.sectionBody,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                color: C.dim,
              }}
            >
              <div style={S.row}>
                <span style={{ ...S.dot(false), background: meshColor }} />
                <span>{t('mesh.label', { count: meshConnected.length })}</span>
              </div>
              <div style={S.row}>
                <span
                  style={{ ...S.dot(false), background: rendezvousColor }}
                />
                <span>
                  {t('advanced.rendezvous', {
                    status: t(`status.${status}`),
                  })}
                </span>
              </div>
            </div>
          </FoldSection>

          {err && (
            <div
              role="alert"
              style={{
                color: C.red,
                padding: '8px 12px',
                borderTop: `1px solid #262626`,
                fontSize: 11,
              }}
            >
              {err}
            </div>
          )}
        </>
      )}
    </FloatingWindow>
  );
}

/** The code a browser on another device enters to open this vspark (see the
 *  `device-code` help section). Shown only to callers on this machine — the
 *  backend refuses the request from anywhere else, and then nothing renders. */
function DeviceCode() {
  const { t } = useTranslation('connections');
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void fetch('/api/mesh/pairing-code')
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { data?: { code?: string } } | null) => {
        if (live && b?.data?.code) setCode(b.data.code);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!code) return null;
  return (
    <div
      className="vs-connections-device-code"
      style={{ ...S.row, marginBottom: 8, color: C.dim }}
      title={t('deviceCode.onlyHere')}
    >
      <span style={{ flex: 1 }}>
        {t('deviceCode.label')}{' '}
        <span
          style={{ fontFamily: 'monospace', color: C.text, letterSpacing: 2 }}
        >
          {code}
        </span>
      </span>
      <HelpButton
        topic="multiplayer"
        anchor="device-code"
        tip={t('deviceCode.tip')}
        size={12}
      />
    </div>
  );
}
