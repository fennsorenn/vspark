import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Square, SquareCheck } from 'lucide-react';
import { useConnectionsStore } from '../../store/connectionsStore';
import {
  getObjectGrantees,
  shareObject,
  shareCollabScene,
} from '../../api/client';
import type { ContextMenuItem } from './ContextMenu';

/** Something that can be shared: a scene_node id and how it is shared. A
 *  scene share is collaborative (the collab endpoint); an object share is a
 *  projection, read-only unless "Allow editing" is on. */
export interface ShareTarget {
  id: string;
  kind: 'object' | 'scene';
}

/** The share picker's rows: "Allow editing", "Everyone connected" and each
 *  connected person, ticked when every target is already shared with them.
 *  Used by the tree's "Share with ▶" submenu (one target, see
 *  `useShareWithItem`) and the Multiplayer window's Share… button (the
 *  selection, or the active scene). Owns the grantee lists and the "Allow
 *  editing" toggle; the grantee lists load while `enabled` is true (the menu
 *  is open). */
export function useShareWithItems(
  targets: ShareTarget[],
  /** False when the menu doesn't offer sharing: skips the grantee fetch. */
  enabled: boolean
): ContextMenuItem[] {
  const { t } = useTranslation('sceneGraph');
  const connectedIds = useConnectionsStore((s) => s.connectedIds);
  const nameById = useConnectionsStore((s) => s.nameById);
  /** Grantee peer ids per target id. */
  const [grantees, setGrantees] = useState<Record<string, string[]>>({});
  /** When set, sharing also grants edit (update/create/delete) rights. */
  const [shareWithEdit, setShareWithEdit] = useState(false);

  // The targets by value, so a new array with the same targets doesn't refetch.
  const key = targets.map((x) => `${x.kind}:${x.id}`).join(',');
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const ids = key
      ? key.split(',').map((k) => k.slice(k.indexOf(':') + 1))
      : [];
    void Promise.all(
      ids.map((id) =>
        getObjectGrantees(id)
          .then((g): [string, string[]] => [id, g])
          .catch((): [string, string[]] => [id, []])
      )
    ).then((rows) => alive && setGrantees(Object.fromEntries(rows)));
    return () => {
      alive = false;
    };
  }, [key, enabled]);

  const sharedWith = (peerId: string) =>
    targets.length > 0 &&
    targets.every((x) => grantees[x.id]?.includes(peerId));

  // Share only — clicking an already-shared peer is a no-op. Un-sharing lives in
  // the Multiplayer window ("Shared by you" section), not here.
  const share = async (granteePeerId: string) => {
    let changed = false;
    for (const target of targets) {
      if (grantees[target.id]?.includes(granteePeerId)) continue;
      try {
        if (target.kind === 'scene') {
          await shareCollabScene(target.id, granteePeerId);
        } else {
          await shareObject(target.id, granteePeerId, 'object', shareWithEdit);
        }
        changed = true;
        setGrantees((g) => ({
          ...g,
          [target.id]: [...(g[target.id] ?? []), granteePeerId],
        }));
      } catch {
        /* ignore */
      }
    }
    // Refresh the Multiplayer window's "Shared by you" list: it stays mounted
    // and only refetches on a revision change (peer events don't fire on a
    // local share), so without this a freshly shared scene/object wouldn't
    // appear there until the next peer event or reload.
    if (changed) useConnectionsStore.getState().bumpRevision();
  };

  const tick = (on: boolean) => (
    <span
      style={{ color: '#4ade80', display: 'inline-flex', alignItems: 'center' }}
    >
      {on ? <Check size={14} /> : null}
    </span>
  );
  const row = (label: ReactNode, right: ReactNode) => (
    <span
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 8,
        flex: 1,
        minWidth: 0,
      }}
    >
      <span
        style={{
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
      {right}
    </span>
  );

  return connectedIds.length === 0
    ? [
        {
          kind: 'item',
          label: t('context.shareNobody'),
          disabled: true,
          onClick: () => {},
        },
      ]
    : [
        {
          kind: 'item',
          keepOpen: true,
          className: 'vs-share-with-edit',
          label: (
            <span
              title={t('context.shareCanEditHint')}
              style={{
                display: 'flex',
                flex: 1,
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                color: shareWithEdit ? '#4ade80' : '#aaa',
              }}
            >
              <span>{t('context.shareCanEdit')}</span>
              {shareWithEdit ? <SquareCheck size={14} /> : <Square size={14} />}
            </span>
          ),
          onClick: () => setShareWithEdit((v) => !v),
        },
        { kind: 'divider' },
        {
          kind: 'item',
          keepOpen: true,
          className: 'vs-share-with-everyone',
          label: row(t('context.shareEveryone'), tick(sharedWith('*'))),
          onClick: () => void share('*'),
        },
        ...connectedIds.map(
          (peerId): ContextMenuItem => ({
            kind: 'item',
            keepOpen: true,
            className: 'vs-share-with-peer',
            label: row(
              nameById[peerId] || peerId.slice(0, 12),
              tick(sharedWith(peerId))
            ),
            onClick: () => void share(peerId),
          })
        ),
      ];
}

/** The "Share with ▶" submenu, reused by the object menu
 *  (`shareKind: 'object'`) and the scene menu (`shareKind: 'scene'`).
 *  `entityId` is the scene_node id being shared (an object root or a scene
 *  root — the backend treats both as a read/write grant on that node + its
 *  subtree). The grantee list loads when the context menu opens. */
export function useShareWithItem(
  entityId: string,
  shareKind: 'object' | 'scene',
  /** False when the menu doesn't offer sharing: skips the grantee fetch. */
  enabled: boolean
): ContextMenuItem {
  const { t } = useTranslation('sceneGraph');
  const targets = useMemo(
    () => [{ id: entityId, kind: shareKind }],
    [entityId, shareKind]
  );
  const items = useShareWithItems(targets, enabled);
  return { kind: 'submenu', label: t('context.shareWith'), items };
}
