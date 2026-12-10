CREATE TABLE IF NOT EXISTS public.dreams_runtime_state (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  state JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.dreams_delete_runtime_records(
  p_collection TEXT,
  p_match JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  IF p_collection IS NULL OR p_collection <> ALL (ARRAY[
    'users', 'locations', 'products', 'cartons', 'inventory', 'customers',
    'sales', 'transfers', 'orders', 'expenses', 'tasks', 'events',
    'announcements', 'documents', 'stockAdjustments', 'stocktaking',
    'returns', 'refunds', 'attendance', 'leave', 'priceHistory',
    'customerPricing', 'projects', 'rolePermissions', 'notifications',
    'audit', 'paymentMethods'
  ]) THEN
    RAISE EXCEPTION 'Unsupported runtime collection: %', p_collection;
  END IF;

  IF p_match IS NULL OR jsonb_typeof(p_match) <> 'object' OR p_match = '{}'::jsonb THEN
    RAISE EXCEPTION 'A non-empty JSON object is required to identify records';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.dreams_runtime_state
    WHERE id = 1 AND jsonb_typeof(state->p_collection) = 'array'
  ) THEN
    RAISE EXCEPTION 'Runtime collection "%" is missing or is not an array', p_collection;
  END IF;

  WITH current_state AS (
  
    SELECT state
    FROM public.dreams_runtime_state
    WHERE id = 1
    FOR UPDATE
  ),
  filtered AS (
    SELECT
      COALESCE(jsonb_agg(elements.item) FILTER (WHERE NOT (elements.item @> p_match)), '[]'::jsonb) AS retained,
      count(*) FILTER (WHERE elements.item @> p_match)::INTEGER AS removed
    FROM current_state
    CROSS JOIN LATERAL jsonb_array_elements(current_state.state->p_collection) AS elements(item)
  )
  UPDATE public.dreams_runtime_state AS runtime
  SET state = jsonb_set(runtime.state, ARRAY[p_collection], filtered.retained, FALSE),
      updated_at = clock_timestamp()
  FROM filtered
  WHERE runtime.id = 1 AND filtered.removed > 0
  RETURNING filtered.removed INTO deleted_count;

  deleted_count := COALESCE(deleted_count, 0);
  IF deleted_count > 0 THEN
    PERFORM pg_notify(
      'dreams_runtime_state_deleted',
      jsonb_build_object(
        'collection', p_collection,
        'deleted_count', deleted_count
      )::TEXT
    );
  END IF;

  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.dreams_delete_runtime_records(TEXT, JSONB) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.dreams_delete_runtime_records(TEXT, JSONB) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.dreams_delete_runtime_records(TEXT, JSONB) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.dreams_delete_runtime_records(TEXT, JSONB) FROM service_role';
  END IF;
END;
$$;
