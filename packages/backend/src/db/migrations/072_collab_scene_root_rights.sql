-- 072_collab_scene_root_rights: a scene share no longer lets its grantee
-- delete the scene.
--
-- A share of a scene root is a collab offer. Its "can edit" grant used to
-- carry create + delete on the root too, so a collaborator's delete of the
-- mounted scene deleted the author's scene. Decided (user, 2026-12-22, audit
-- P#1): the collaborator edits the root (read + update) and has full rights
-- inside the scene; those come from the collab link's grant, issued at boot
-- (mesh/collab.ts collabSceneGrants). Shares of other objects are unchanged.
UPDATE grants
   SET can_create = 0, can_delete = 0
 WHERE entity_rtype = 'scene_node'
   AND entity_id IN (SELECT id FROM scene_nodes WHERE kind = 'scene');
