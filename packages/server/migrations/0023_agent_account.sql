-- Up Migration
-- Agent and token are one thing, and its name is its Connector account: the username of the login had a second copy of it.
-- Actors that are this agent follow the new name. Nothing else changes: tokens keep their digest and actors their id.
DO $$
DECLARE taken text;
BEGIN
  SELECT string_agg(t.name, ', ') INTO taken FROM agent_tokens t JOIN agent_logins l ON l.agent_id = t.id
    WHERE EXISTS (SELECT 1 FROM agent_tokens o LEFT JOIN agent_logins ol ON ol.agent_id = o.id WHERE o.id <> t.id AND lower(coalesce(ol.username, o.name)) = lower(l.username));
  IF taken IS NOT NULL THEN
    RAISE EXCEPTION 'Agents share one Connector account (%): revoke the extra token before upgrading', taken;
  END IF;
END $$;

-- An actor is the agent by its name, or by its account when it is the only agent actor of the project with that account.
WITH renamed AS (
  SELECT t.name AS old, l.username AS new FROM agent_tokens t JOIN agent_logins l ON l.agent_id = t.id
), converted AS (
  SELECT d.project_id, jsonb_set(d.directory, '{actors}', coalesce((
    SELECT jsonb_agg(CASE WHEN r.new IS NULL THEN e.actor ELSE e.actor || jsonb_build_object('name', r.new, 'account', r.new) END ORDER BY e.at)
    FROM jsonb_array_elements(d.directory -> 'actors') WITH ORDINALITY AS e(actor, at)
    LEFT JOIN LATERAL (
      SELECT new FROM renamed
      WHERE e.actor ->> 'kind' = 'agent' AND (lower(e.actor ->> 'name') IN (lower(old), lower(new)) OR (lower(e.actor ->> 'account') = lower(new)
        AND (SELECT count(*) FROM jsonb_array_elements(d.directory -> 'actors') x WHERE x ->> 'kind' = 'agent' AND lower(x ->> 'account') = lower(new)) = 1))
      LIMIT 1
    ) r ON true
  ), '[]'::jsonb)) AS directory
  FROM actor_directories d
)
UPDATE actor_directories d SET directory = c.directory, revision = d.revision + 1 FROM converted c WHERE d.project_id = c.project_id AND d.directory <> c.directory;

UPDATE agent_tokens t SET name = l.username FROM agent_logins l WHERE l.agent_id = t.id AND t.name <> l.username;
ALTER TABLE agent_logins DROP COLUMN username;

-- Permissions are cumulative: execute includes read, administrator (once "administer") includes both.
WITH converted AS (
  SELECT d.project_id, jsonb_set(d.directory, '{actors}', coalesce((
    SELECT jsonb_agg(e.actor || jsonb_build_object('permissions', CASE
      WHEN e.actor -> 'permissions' ?| array['administrator', 'administer'] THEN '["read", "execute", "administrator"]'::jsonb
      WHEN e.actor -> 'permissions' ? 'execute' THEN '["read", "execute"]'::jsonb
      WHEN e.actor -> 'permissions' ? 'read' THEN '["read"]'::jsonb
      ELSE '[]'::jsonb END) ORDER BY e.at)
    FROM jsonb_array_elements(d.directory -> 'actors') WITH ORDINALITY AS e(actor, at)
  ), '[]'::jsonb)) AS directory
  FROM actor_directories d
)
UPDATE actor_directories d SET directory = c.directory, revision = d.revision + 1 FROM converted c WHERE d.project_id = c.project_id AND d.directory <> c.directory;
