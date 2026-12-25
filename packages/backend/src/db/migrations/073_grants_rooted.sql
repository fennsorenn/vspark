-- 073_grants_rooted: stored grants become (grantee, root node, rights).
--
-- Phase 2 of dev-notes/plans/mesh-home-tree.md ("Grants as (root, types,
-- rights)"). A grant now names a root node and covers it and everything
-- below it; the rights rule (read/update at the root and below, create below
-- it, delete below it, never on the root) replaces the old include_descendants
-- / path_prefix selector. Types are not stored: every stored row is a share
-- grant on a scene subtree, and the DAO (sync/grants.ts) gives each one
-- SCENE_TREE_TYPES.
--
-- The table is rebuilt (SQLite can't drop a UNIQUE constraint in place).
-- Rows keep their ids, rights and created_at; a '*' grantee (a "share with
-- everyone connected" share) is kept. Rows of shapes the share code never
-- wrote are dropped: a '*' entity type or id, a grant on one node only
-- (include_descendants = 0) and a path-prefixed grant. Two kept
-- rows can't collapse onto one (grantee, root): the old UNIQUE constraint
-- already made (grantee, entity_rtype, entity_id) unique among rows with
-- include_descendants = 1 and path_prefix = ''.
CREATE TABLE grants_new (
  id         TEXT PRIMARY KEY,
  grantee    TEXT NOT NULL,            -- peer id (server or participant)
  root_rtype TEXT NOT NULL,            -- type of the root node, e.g. 'scene_node'
  root_id    TEXT NOT NULL,            -- id of the root node
  can_read   INTEGER NOT NULL DEFAULT 0,
  can_update INTEGER NOT NULL DEFAULT 0,
  can_create INTEGER NOT NULL DEFAULT 0,
  can_delete INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (grantee, root_rtype, root_id)
);
INSERT INTO grants_new
  (id, grantee, root_rtype, root_id, can_read, can_update, can_create, can_delete, created_at)
SELECT id, grantee, entity_rtype, entity_id, can_read, can_update, can_create, can_delete, created_at
  FROM grants
 WHERE entity_rtype <> '*'
   AND entity_id <> '*'
   AND include_descendants = 1
   AND path_prefix = '';
DROP TABLE grants;
ALTER TABLE grants_new RENAME TO grants;
CREATE INDEX IF NOT EXISTS idx_grants_grantee ON grants(grantee);
