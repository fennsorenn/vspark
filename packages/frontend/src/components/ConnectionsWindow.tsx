/**
 * Connections window (Phase 5 multiplayer). Layout (top → bottom):
 *   - your display name (per project) + server ID
 *   - incoming connection prompts
 *   - currently-connected members, each with a collapsible "shared by them"
 *     section and a Disconnect (without unpairing) button
 *   - collapsed Pairing section (create/copy code, join)
 *   - collapsed Contacts section (connect; unpair with confirm)
 *
 * Live updates arrive via the mp_* WS messages → connectionsStore; this
 * component drives the REST actions. See dev-notes/plans/multiplayer-phase5.md.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Clapperboard, Package, Link2, X } from 'lucide-react';
import { useConnectionsStore } from '../store/connectionsStore';
import { useEditorStore } from '../store/editorStore';
import { HelpButton } from '../help/HelpButton';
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
  collapseHeader: {
    fontSize: 10,
    fontWeight: 700,
    color: C.dim,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    margin: '12px 0 4px',
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    cursor: 'pointer',
    userSelect: 'none',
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
  dot: (on: boolean): React.CSSProperties => ({
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: on ? C.green : C.dim,
    flexShrink: 0,
  }),
};

function Collapsible({
  fold,
  title,
  children,
  defaultOpen = false,
}: {
  /** The key its open / closed state is remembered under (lib/folds.ts). */
  fold: string;
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useFold(fold, defaultOpen);
  return (
    <div>
      <div style={S.collapseHeader} onClick={() => setOpen((o) => !o)}>
        <span style={{ width: 8 }}>{open ? '▾' : '▸'}</span>
        {title}
      </div>
      {open && children}
    </div>
  );
}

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
  const offers = useOffers(peer.peerId);
  const setSubscribed = useConnectionsStore((s) => s.setSubscribed);
  const activeSceneId = useEditorStore((s) => s.activeSceneId);
  const projectId = useEditorStore((s) => s.projectId);
  const setActiveScene = useEditorStore((s) => s.setActiveScene);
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
    <div
      style={{
        background: C.card,
        border: `1px solid ${C.border}`,
        borderRadius: 6,
        padding: '6px 8px',
        marginBottom: 6,
      }}
    >
      <div style={S.row}>
        <span style={S.dot(true)} />
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {peer.displayName || peer.peerId.slice(0, 12)}
        </span>
        <button style={S.btn()} disabled={busy} onClick={onDisconnect}>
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
      <div
        style={{
          ...S.row,
          marginTop: 4,
          cursor: 'pointer',
          color: C.dim,
          fontSize: 11,
        }}
        onClick={() => setOpen((o) => !o)}
      >
        <span style={{ width: 8 }}>{open ? '▾' : '▸'}</span>
        {t('shared.label')} {offers.length > 0 && `(${offers.length})`}
        <span onClick={(e) => e.stopPropagation()}>
          <HelpButton
            topic="multiplayer"
            anchor="sharing"
            tip={t('shared.helpTip')}
            size={12}
          />
        </span>
      </div>
      {open && (
        <div style={{ paddingLeft: 14, paddingTop: 2 }}>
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

/** Objects/scenes this server shares with others, each with an unshare button. */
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
    <>
      <div style={S.section}>
        {t('sharedByYou.label')} {shares.length > 0 && `(${shares.length})`}
        {shares.some((s) => s.shareKind === 'scene') && (
          <HelpButton
            topic="multiplayer"
            anchor="shared-sounds"
            tip={t('sharedByYou.soundsTip')}
            size={12}
          />
        )}
      </div>
      {shares.length === 0 && (
        <div style={{ color: C.dim, fontSize: 11, padding: '2px 0' }}>
          {t('sharedByYou.empty')}
        </div>
      )}
      {shares.map((s) => (
        <Fragment key={s.objectId}>
          <div style={{ ...S.row, marginBottom: 4, fontSize: 11 }}>
            <span
              style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}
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
                {s.grantees.map((g) => nameById[g] || g.slice(0, 6)).join(', ')}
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
    </>
  );
}

export function ConnectionsWindow({ visible }: { visible: boolean }) {
  const { t } = useTranslation('connections');
  const projectId = useEditorStore((s) => s.projectId);
  const [pos, setPos] = useState({ x: 80, y: 90 });
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);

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
  const [code, setCode] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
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

  const onDragDown = (e: React.MouseEvent) => {
    dragRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    const move = (ev: MouseEvent) => {
      if (dragRef.current)
        setPos({
          x: ev.clientX - dragRef.current.dx,
          y: ev.clientY - dragRef.current.dy,
        });
    };
    const up = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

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

  const statusColor =
    status === 'ready' ? C.green : status === 'connecting' ? '#fbbf24' : C.dim;
  const connected = peers.filter((p) => p.connected);
  const contacts = peers.filter((p) => !p.connected);

  return (
    <div
      style={{
        position: 'fixed',
        left: pos.x,
        top: pos.y,
        width: 340,
        maxHeight: '80vh',
        overflowY: 'auto',
        background: C.bg,
        border: `1px solid ${C.border}`,
        borderRadius: 8,
        boxShadow: '0 4px 24px rgba(0,0,0,.6)',
        color: C.text,
        fontFamily: 'system-ui, sans-serif',
        fontSize: 12,
        zIndex: 9000,
      }}
    >
      <div
        onMouseDown={onDragDown}
        style={{
          ...S.row,
          padding: '6px 10px',
          background: C.panel,
          borderRadius: '8px 8px 0 0',
          cursor: 'grab',
          borderBottom: `1px solid ${C.border}`,
        }}
      >
        <span style={{ fontWeight: 600, flex: 1 }}>
          <Link2 size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
          {t('window.title')}
        </span>
        <span
          style={{ ...S.dot(false), background: statusColor }}
          title={t(`status.${status}`)}
        />
        <HelpButton topic="multiplayer" tip={t('help.tip')} size={12} />
      </div>

      <div style={{ padding: 10 }}>
        <DeviceCode />
        {!enabled && (
          <div style={{ color: C.dim, padding: '8px 0' }}>{t('disabled')}</div>
        )}

        {enabled && (
          <>
            {/* Display name */}
            <div style={S.section}>{t('name.label')}</div>
            <input
              style={S.input}
              value={name}
              placeholder={t('name.placeholder')}
              maxLength={64}
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => e.key === 'Enter' && saveName()}
            />

            {/* Direct mesh status (live P2P data channels) */}
            <div style={{ ...S.row, marginTop: 6, color: C.dim }}>
              <span style={S.dot(meshConnected.length > 0)} />
              <span>{t('mesh.label', { count: meshConnected.length })}</span>
            </div>

            {/* Incoming requests */}
            {incoming.length > 0 && (
              <>
                <div style={S.section}>{t('requests.label')}</div>
                {incoming.map((r) => (
                  <div key={r.peerId} style={{ ...S.row, marginBottom: 4 }}>
                    <span style={{ flex: 1 }}>
                      {r.displayName || r.peerId.slice(0, 10)}
                    </span>
                    <button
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
              </>
            )}

            {/* Connected members */}
            <div style={S.section}>
              {t('connected.label')}{' '}
              {connected.length > 0 && `(${connected.length})`}
            </div>
            {connected.length === 0 && (
              <div style={{ color: C.dim, padding: '2px 0' }}>
                {t('connected.empty')}
              </div>
            )}
            {connected.map((p) => (
              <ConnectedMember
                key={p.peerId}
                peer={p}
                busy={busy}
                onDisconnect={() => run(() => peerDisconnect(p.peerId))}
              />
            ))}

            {/* Objects/scenes I share with others (+ unshare) */}
            <SharedByYou />

            {/* Pairing (collapsed) */}
            <Collapsible
              fold="connections.pairing"
              title={t('pairingPeer.label')}
            >
              <div style={{ ...S.row, marginBottom: 6 }}>
                <button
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
                    <button
                      style={S.btn()}
                      onClick={() => navigator.clipboard?.writeText(code)}
                      title={t('pairingPeer.copyCode')}
                    >
                      {t('pairingPeer.copyCode')}
                    </button>
                  </>
                )}
              </div>
              <div style={S.row}>
                <input
                  style={S.input}
                  placeholder={t('pairingPeer.codePlaceholder')}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                />
                <button
                  style={S.btn()}
                  disabled={busy || !joinCode.trim()}
                  onClick={() =>
                    run(async () => {
                      await pairJoin(joinCode.trim());
                      setJoinCode('');
                    })
                  }
                >
                  {t('pairingPeer.join')}
                </button>
              </div>
            </Collapsible>

            {/* Contacts (collapsed) */}
            <Collapsible
              fold="connections.contacts"
              title={`${t('contacts.label')} (${contacts.length})`}
            >
              {contacts.length === 0 && (
                <div style={{ color: C.dim, padding: '2px 0' }}>
                  {t('contacts.empty')}
                </div>
              )}
              {contacts.map((p) => (
                <div key={p.peerId} style={{ ...S.row, marginBottom: 4 }}>
                  <span
                    style={{
                      flex: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {p.displayName || p.peerId.slice(0, 12)}
                  </span>
                  <button
                    style={S.btn('primary')}
                    disabled={busy}
                    onClick={() => run(() => peerConnect(p.peerId))}
                  >
                    {t('contacts.connect')}
                  </button>
                  {confirmRemove === p.peerId ? (
                    <button
                      style={S.btn('danger')}
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await peerRemove(p.peerId);
                          setConfirmRemove(null);
                        })
                      }
                    >
                      {t('contacts.confirmRemove')}
                    </button>
                  ) : (
                    <button
                      style={S.btn('danger')}
                      disabled={busy}
                      onClick={() => setConfirmRemove(p.peerId)}
                      title={t('contacts.remove')}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              ))}
            </Collapsible>

            {err && (
              <div style={{ color: C.red, marginTop: 8, fontSize: 11 }}>
                {err}
              </div>
            )}
          </>
        )}
      </div>
    </div>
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
    <div style={{ ...S.row, marginBottom: 8, color: C.dim }}>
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
