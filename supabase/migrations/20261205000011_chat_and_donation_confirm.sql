-- Migration 011: Fix chat_messages RLS, add donations insert RLS + confirm_donation RPC

-- 1. Security-definer helper for chat_messages RLS (avoids nested RLS issues)
CREATE OR REPLACE FUNCTION public.can_access_alert_chat(
  p_alert_id BIGINT,
  p_request_id BIGINT DEFAULT NULL,
  p_sender_role TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.request_alerts ra
    JOIN public.blood_requests r ON r.id = ra.request_id
    WHERE ra.id = p_alert_id
      AND (p_request_id IS NULL OR ra.request_id = p_request_id)
      AND ra.status = 'accepted'
      AND (
        (
          ra.donor_id = public.current_app_user_id()
          AND (p_sender_role IS NULL OR p_sender_role = 'donor')
        )
        OR (
          r.requester_id = public.current_app_user_id()
          AND (p_sender_role IS NULL OR p_sender_role = 'requester')
        )
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.can_access_alert_chat(BIGINT, BIGINT, TEXT) TO authenticated;

DROP POLICY IF EXISTS "chat_select_authorized_only" ON public.chat_messages;
CREATE POLICY "chat_select_authorized_only" ON public.chat_messages
  FOR SELECT TO authenticated
  USING (public.can_access_alert_chat(alert_id, NULL, NULL));

DROP POLICY IF EXISTS "chat_insert_authorized_only" ON public.chat_messages;
CREATE POLICY "chat_insert_authorized_only" ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = public.current_app_user_id()
    AND public.can_access_alert_chat(alert_id, request_id, sender_role)
  );

-- 2. Allow donors to insert their own pending donation row when pledging/accepting
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'donations' AND policyname = 'donations_insert_donor_self'
  ) THEN
    CREATE POLICY "donations_insert_donor_self" ON public.donations
      FOR INSERT TO authenticated
      WITH CHECK (
        donor_id = public.current_app_user_id()
        AND EXISTS (
          SELECT 1 FROM public.request_alerts ra
          WHERE ra.id = donations.alert_id
            AND ra.request_id = donations.request_id
            AND ra.donor_id = public.current_app_user_id()
        )
      );
  END IF;
END $$;

-- 3. RPC: Dual-sided donation confirmation (donor + requester)
CREATE OR REPLACE FUNCTION public.confirm_donation(
  p_donation_id BIGINT,
  p_side TEXT,
  p_no_show BOOLEAN DEFAULT FALSE
)
RETURNS public.donations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT := public.current_app_user_id();
  v_don public.donations%ROWTYPE;
  v_req public.blood_requests%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_don FROM public.donations WHERE id = p_donation_id;
  IF v_don.id IS NULL THEN
    RAISE EXCEPTION 'Donation record not found.';
  END IF;

  SELECT * INTO v_req FROM public.blood_requests WHERE id = v_don.request_id;

  IF p_side = 'donor' THEN
    IF v_don.donor_id <> v_actor AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only the assigned donor can confirm donor side.';
    END IF;
    UPDATE public.donations
    SET donor_confirmed_at = COALESCE(donor_confirmed_at, NOW())
    WHERE id = p_donation_id
    RETURNING * INTO v_don;
  ELSIF p_side = 'requester' THEN
    IF v_req.requester_id <> v_actor AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only the requester can confirm requester side.';
    END IF;
    IF p_no_show THEN
      UPDATE public.donations
      SET status = 'no_show',
          requester_confirmed_at = COALESCE(requester_confirmed_at, NOW())
      WHERE id = p_donation_id
      RETURNING * INTO v_don;
      RETURN v_don;
    END IF;
    UPDATE public.donations
    SET requester_confirmed_at = COALESCE(requester_confirmed_at, NOW())
    WHERE id = p_donation_id
    RETURNING * INTO v_don;
  ELSE
    RAISE EXCEPTION 'Invalid confirmation side: %', p_side;
  END IF;

  IF v_don.donor_confirmed_at IS NOT NULL AND v_don.requester_confirmed_at IS NOT NULL AND v_don.status = 'pending' THEN
    UPDATE public.donations
    SET status = 'confirmed',
        donated_on = COALESCE(donated_on, CURRENT_DATE)
    WHERE id = p_donation_id
    RETURNING * INTO v_don;

    UPDATE public.donors
    SET successful_donations = successful_donations + 1,
        last_donation_date = CURRENT_DATE
    WHERE user_id = v_don.donor_id;

    UPDATE public.blood_requests
    SET units_accepted = units_accepted + 1,
        status = CASE WHEN units_accepted + 1 >= units_needed THEN 'filled' ELSE status END
    WHERE id = v_don.request_id;
  END IF;

  RETURN v_don;
END;
$$;

GRANT EXECUTE ON FUNCTION public.confirm_donation(BIGINT, TEXT, BOOLEAN) TO authenticated;
