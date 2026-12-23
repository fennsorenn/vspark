-- 074_cache_tombstones: forget the lasting delete records of cached documents.
--
-- Phase 4 of dev-notes/plans/mesh-home-tree.md ("Caches follow their
-- subscriptions"). A server keeps lasting delete records (mesh_tombstones)
-- only for the documents it is the home of. A scene it mounts from a peer is
-- a cache of that peer's home: a removal there leaves an in-memory tombstone
-- only, and the author's snapshot answers for the scene when the
-- subscription renews. The rows written for mounted scenes before this phase
-- go: the scene root's own record, and every record whose ancestors (as
-- stored since migration 042) include a mounted scene root.
DELETE FROM mesh_tombstones
WHERE id IN (SELECT scene_id FROM collab_scenes WHERE role = 'mounted')
   OR EXISTS (
     SELECT 1
     FROM collab_scenes c, json_each(mesh_tombstones.ancestors) a
     WHERE c.role = 'mounted' AND a.value = c.scene_id
   );
