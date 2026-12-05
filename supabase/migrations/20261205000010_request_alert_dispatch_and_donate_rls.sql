-- Migration 010: Dispatch request alerts to matching donors + owner donor-contact RPC + donor self-accept RLS

-- 1. Allow authenticated donors to accept/join an open request directly ("Select & Donate")
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'request_alerts' AND policyname = 'alerts_insert_donor_self'
  ) THEN
    CREATE POLICY "alerts_insert_donor_self" ON public.request_alerts
      FOR INSERT TO authenticated
      WITH CHECK (
        donor_id = public.current_app_user_id()
        AND EXISTS (
          SELECT 1 FROM public.blood_requests r
          WHERE r.id = request_alerts.request_id AND r.status = 'open'
        )
      );
  END IF;
END $$;

-- 2. RPC: Dispatch alerts to matching eligible donors when a blood request is published
CREATE OR REPLACE FUNCTION public.dispatch_request_alerts(
  p_request_id BIGINT,
  p_limit INTEGER DEFAULT 10
)
RETURNS TABLE (
  id BIGINT,
  donor_id BIGINT,
  distance_km DOUBLE PRECISION
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.blood_requests%ROWTYPE;
  v_actor BIGINT := public.current_app_user_id();
  v_limit INTEGER;
BEGIN
  SELECT * INTO v_req FROM public.blood_requests WHERE public.blood_requests.id = p_request_id;
  IF v_req.id IS NULL THEN
    RETURN;
  END IF;

  IF v_actor IS NULL OR (v_req.requester_id <> v_actor AND NOT public.is_admin()) THEN
    RAISE EXCEPTION 'Only the requester can dispatch alerts for this request.';
  END IF;

  v_limit := CASE
    WHEN v_req.alert_mode = 'all_eligible' THEN 50
    ELSE GREATEST(1, LEAST(50, COALESCE(p_limit, 10)))
  END;

  RETURN QUERY
  WITH candidates AS (
    SELECT
      d.user_id AS c_donor_id,
      round((6371 * acos(least(1.0, greatest(-1.0,
        cos(radians(v_req.lat)) * cos(radians(d.lat_fuzzed)) * cos(radians(d.lng_fuzzed) - radians(v_req.lng)) +
        sin(radians(v_req.lat)) * sin(radians(d.lat_fuzzed))
      ))))::numeric, 1)::double precision AS c_dist_km,
      d.rank_score
    FROM public.donors d
    JOIN public.users u ON u.id = d.user_id
    WHERE u.status = 'active'
      AND d.availability_status = 'available'
      AND d.hidden_from_search = FALSE
      AND d.user_id <> v_req.requester_id
      AND EXISTS (
        SELECT 1 FROM public.blood_group_compatibility c
        WHERE c.donor_group = d.blood_group AND c.recipient_group = v_req.blood_group
      )
      AND (
        d.last_donation_date IS NULL
        OR (d.gender = 'female' AND d.last_donation_date <= CURRENT_DATE - INTERVAL '120 days')
        OR (d.gender <> 'female' AND d.last_donation_date <= CURRENT_DATE - INTERVAL '90 days')
      )
      AND (6371 * acos(least(1.0, greatest(-1.0,
        cos(radians(v_req.lat)) * cos(radians(d.lat_fuzzed)) * cos(radians(d.lng_fuzzed) - radians(v_req.lng)) +
        sin(radians(v_req.lat)) * sin(radians(d.lat_fuzzed))
      )))) <= COALESCE(v_req.max_radius_km, 35)
    ORDER BY c_dist_km ASC, d.rank_score DESC
    LIMIT v_limit
  ),
  ranked AS (
    SELECT
      c_donor_id,
      c_dist_km,
      ROW_NUMBER() OVER (ORDER BY c_dist_km ASC, rank_score DESC) AS rnk
    FROM candidates
  ),
  inserted AS (
    INSERT INTO public.request_alerts (
      request_id, donor_id, batch_no, radius_km, rank_position,
      status, sent_at, response_deadline, token_hash, token_expires_at
    )
    SELECT
      v_req.id,
      r.c_donor_id,
      1,
      COALESCE(v_req.current_radius_km, 5),
      r.rnk,
      'sent',
      NOW(),
      NOW() + INTERVAL '15 minutes',
      md5(random()::text || clock_timestamp()::text || r.c_donor_id::text),
      NOW() + INTERVAL '24 hours'
    FROM ranked r
    ON CONFLICT (request_id, donor_id) DO NOTHING
    RETURNING public.request_alerts.id, public.request_alerts.donor_id
  )
  SELECT i.id, i.donor_id, rk.c_dist_km AS distance_km
  FROM inserted i
  JOIN ranked rk ON rk.c_donor_id = i.donor_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.dispatch_request_alerts(BIGINT, INTEGER) TO authenticated;

-- 3. RPC: Reveal accepted donor contact details ONLY to request owner or admin
CREATE OR REPLACE FUNCTION public.get_request_accepted_donors(p_request_id BIGINT)
RETURNS TABLE (
  alert_id BIGINT,
  donor_id BIGINT,
  donor_name TEXT,
  donor_phone TEXT,
  blood_group TEXT,
  verification_level TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.blood_requests%ROWTYPE;
  v_actor BIGINT := public.current_app_user_id();
BEGIN
  SELECT * INTO v_req FROM public.blood_requests WHERE public.blood_requests.id = p_request_id;
  IF v_req.id IS NULL THEN
    RETURN;
  END IF;

  IF v_actor IS NULL OR (v_req.requester_id <> v_actor AND NOT public.is_admin()) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    ra.id AS alert_id,
    ra.donor_id,
    u.name AS donor_name,
    u.phone AS donor_phone,
    d.blood_group,
    d.verification_level
  FROM public.request_alerts ra
  JOIN public.users u ON u.id = ra.donor_id
  LEFT JOIN public.donors d ON d.user_id = ra.donor_id
  WHERE ra.request_id = p_request_id
    AND ra.status = 'accepted';
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_request_accepted_donors(BIGINT) TO authenticated;
