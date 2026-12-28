import { useEffect, useState } from 'react';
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

/** The "Share with ▶" submenu, reused by the object menu
 *  (`shareKind: 'object'`) and the scene menu (`shareKind: 'scene'`). Owns its
 *  grantee list + the "Allow editing" toggle. `entityId` is the scene_node id
 *  being shared (an object root or a scene root — the backend treats both as a
 *  read/write grant on that node + its subtree). The grantee list loads when
 *  the context menu opens. */
export function useShareWithItem(
  entityId: string,
  shareKind: 'object' | 'scene',
  /** False when the menu doesn't offer sharing: skips the grantee fetch. */
  enabled: boolean
): ContextMenuItem {
  const { t } = useTranslation('sceneGraph');
  const connectedIds = useConnectionsStore((s) => s.connectedIds);
  const nameById = useConnectionsStore((s) => s.nameById);
  const [grantees, setGrantees] = useState<string[]>([]);
  /** When set, sharing also grants edit (update/create/delete) rights. */
  const [shareWithEdit, setShareWithEdit] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void getObjectGrantees(entityId)
      .then((g) => alive && setGrantees(g))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [entityId, enabled]);

  // Share only — clicking an already-shared peer is a no-op. Un-sharing lives in
  // the Connections window ("Shared by you" section), not here. A scene share is
  // collaborative (the collab endpoint); an object share is a read-only projection.
  const share = async (granteePeerId: string) => {
    if (grantees.includes(granteePeerId)) return;
    try {
      if (shareKind === 'scene') {
        await shareCollabScene(entityId, granteePeerId);
      } else {
        await shareObject(entityId, granteePeerId, shareKind, shareWithEdit);
      }
      setGrantees((g) => [...g, granteePeerId]);
      // Refresh the Connections window's "Shared by you" list: it stays mounted
      // and only refetches on a revision change (peer events don't fire on a
      // local share), so without this a freshly shared scene/object wouldn't
      // appear there until the next peer event or reload.
      useConnectionsStore.getState().bumpRevision();
    } catch {
      /* ignore */
    }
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

  const items: ContextMenuItem[] =
    connectedIds.length === 0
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
                {shareWithEdit ? (
                  <SquareCheck size={14} />
                ) : (
                  <Square size={14} />
                )}
              </span>
            ),
            onClick: () => setShareWithEdit((v) => !v),
          },
          { kind: 'divider' },
          {
            kind: 'item',
            keepOpen: true,
            label: row(
              t('context.shareEveryone'),
              tick(grantees.includes('*'))
            ),
            onClick: () => void share('*'),
          },
          ...connectedIds.map(
            (peerId): ContextMenuItem => ({
              kind: 'item',
              keepOpen: true,
              label: row(
                nameById[peerId] || peerId.slice(0, 12),
                tick(grantees.includes(peerId))
              ),
              onClick: () => void share(peerId),
            })
          ),
        ];
  return { kind: 'submenu', label: t('context.shareWith'), items };
}
