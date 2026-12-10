-- Returns only the signed-in patient's position at the requested clinic.
CREATE OR REPLACE FUNCTION public.my_queue_position(clinic UUID)
RETURNS BIGINT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH latest AS (
    SELECT DISTINCT ON (user_id) user_id, event_type, created_at, id
    FROM public.queue_events
    WHERE location_id = clinic AND auth.uid() IS NOT NULL
    ORDER BY user_id, created_at DESC, id DESC
  ), waiting AS (
    SELECT user_id, row_number() OVER (ORDER BY created_at, id) AS position
    FROM latest WHERE event_type = 'check_in'
  )
  SELECT position FROM waiting WHERE user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_queue_position(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_queue_position(UUID) TO authenticated;
