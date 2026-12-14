-- 056_project_active: projects can be switched on and off (plan:
-- dev-notes/plans/project-activation.md). An inactive project keeps its data
-- and can be edited, but none of it runs on the server: behaviors, Logic
-- graphs, actions, autoplay clips, chat and OBS connections, plugin work.
--
-- Every existing project stays active (decided by the user, 2026-12-14);
-- peer-owned rows (mounted collab scenes) keep the default too. Imported
-- projects arrive inactive (projectArchive/tables.ts).
ALTER TABLE projects ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
