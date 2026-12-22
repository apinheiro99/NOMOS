-- Up Migration
-- Only the assignee moves a card, so the two rules that said so are gone from every stored workflow: published, draft and deleted.
-- A State that only one actor could leave (Human Decision) keeps that protection: the ways into it that assigned nobody give the card to that actor.
CREATE FUNCTION pg_temp.assigned_to_mover(document jsonb) RETURNS jsonb LANGUAGE sql AS $$
  WITH moves AS (
    SELECT t.value AS move, t.n, (SELECT g.value -> 'params' ->> 'actor' FROM jsonb_array_elements(t.value -> 'guards') g(value) WHERE g.value ->> 'pill' = 'actor-required' LIMIT 1) AS sole
    FROM jsonb_array_elements(document -> 'transitions') WITH ORDINALITY t(value, n)
  ), guarded AS (
    SELECT move ->> 'from' AS state, min(sole) AS actor FROM moves GROUP BY 1 HAVING count(*) = count(sole) AND min(sole) = max(sole)
  )
  SELECT CASE WHEN jsonb_typeof(document -> 'transitions') IS DISTINCT FROM 'array' THEN document ELSE jsonb_set(document, '{transitions}', coalesce((
    SELECT jsonb_agg(CASE WHEN w.actor IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(m.move -> 'effects') e(value) WHERE e.value ->> 'pill' LIKE 'assign-%') THEN m.move
      ELSE jsonb_set(m.move, '{effects}', (m.move -> 'effects') || jsonb_build_object('id', (m.move ->> 'id') || '--receiver', 'pill', 'assign-actor', 'version', 1, 'params', jsonb_build_object('actor', w.actor))) END ORDER BY m.n)
    FROM moves m LEFT JOIN guarded w ON w.state = m.move ->> 'to'), '[]'::jsonb)) END
$$;
CREATE FUNCTION pg_temp.without_owner_rules(document jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT CASE WHEN jsonb_typeof(document -> 'transitions') IS DISTINCT FROM 'array' THEN document ELSE jsonb_set(document, '{transitions}', coalesce((
    SELECT jsonb_agg(jsonb_set(t.value, '{guards}', coalesce((
      SELECT jsonb_agg(g.value ORDER BY g.n) FROM jsonb_array_elements(t.value -> 'guards') WITH ORDINALITY g(value, n)
      WHERE g.value ->> 'pill' NOT IN ('owner-required', 'actor-required')), '[]'::jsonb)) ORDER BY t.n)
    FROM jsonb_array_elements(document -> 'transitions') WITH ORDINALITY t(value, n)), '[]'::jsonb)) END
$$;
UPDATE workflow_versions SET document = pg_temp.without_owner_rules(pg_temp.assigned_to_mover(document));
UPDATE deleted_items SET data = jsonb_set(data, '{document}', pg_temp.without_owner_rules(pg_temp.assigned_to_mover(data -> 'document'))) WHERE kind = 'Workflow version';
