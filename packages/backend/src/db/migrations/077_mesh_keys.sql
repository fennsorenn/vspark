-- 077_mesh_keys: the key pair this server signs its mesh writes with.
--
-- Mesh 0.4 signs every write, and grants name a server by its key. It is a
-- pair of its own, apart from the identity key above (private_key), which
-- signs the handshakes between servers: one key, one use. Made on first use
-- (multiplayer/identity.ts). dev-notes/plans/mesh-0.4-switch.md.
ALTER TABLE server_identity ADD COLUMN mesh_public_key TEXT;
ALTER TABLE server_identity ADD COLUMN mesh_secret_key TEXT;
