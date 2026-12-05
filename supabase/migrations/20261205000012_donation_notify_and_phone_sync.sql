-- Migration 012: Immediate requester notification on donor confirmation, duplicate guard, & phone fallback

-- 1. Update confirm_donation to prevent duplicate confirmations & notify requester immediately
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
  v_donor_name TEXT;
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
    IF v_don.donor_confirmed_at IS NOT NULL THEN
      RAISE EXCEPTION 'You have already confirmed this donation.';
    END IF;

    UPDATE public.donations
    SET donor_confirmed_at = NOW()
    WHERE id = p_donation_id
    RETURNING * INTO v_don;

    SELECT COALESCE(name_masked, name, 'A donor') INTO v_donor_name
    FROM public.users WHERE id = v_don.donor_id;

    INSERT INTO public.notifications (user_id, type, channel, request_id, alert_id, title, body)
    VALUES (
      v_req.requester_id,
      'donor_response',
      'in_app',
      v_req.id,
      v_don.alert_id,
      format('Donor Confirmed Donation (%s)', v_req.blood_group),
      format('%s confirmed they donated %s blood for Request #%s. Open Tracking to view their contact and confirm receipt.', v_donor_name, v_req.blood_group, v_req.id)
    );

  ELSIF p_side = 'requester' THEN
    IF v_req.requester_id <> v_actor AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only the requester can confirm requester side.';
    END IF;
    IF v_don.requester_confirmed_at IS NOT NULL THEN
      RAISE EXCEPTION 'Requester has already confirmed this donation.';
    END IF;

    IF p_no_show THEN
      UPDATE public.donations
      SET status = 'no_show',
          requester_confirmed_at = NOW()
      WHERE id = p_donation_id
      RETURNING * INTO v_don;
      RETURN v_don;
    END IF;

    UPDATE public.donations
    SET requester_confirmed_at = NOW()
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

-- 2. Update get_request_accepted_donors with auth.users phone fallback
DROP FUNCTION IF EXISTS public.get_request_accepted_donors(BIGINT);
CREATE OR REPLACE FUNCTION public.get_request_accepted_donors(p_request_id BIGINT)
RETURNS TABLE (
  alert_id BIGINT,
  donor_id BIGINT,
  donor_name TEXT,
  donor_phone TEXT,
  blood_group TEXT,
  verification_level INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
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
    COALESCE(NULLIF(u.name, ''), NULLIF(au.raw_user_meta_data->>'name', ''), 'Donor') AS donor_name,
    COALESCE(NULLIF(u.phone, ''), NULLIF(au.raw_user_meta_data->>'phone', ''), '') AS donor_phone,
    d.blood_group,
    d.verification_level
  FROM public.request_alerts ra
  JOIN public.users u ON u.id = ra.donor_id
  LEFT JOIN auth.users au ON au.id = u.auth_uid
  LEFT JOIN public.donors d ON d.user_id = ra.donor_id
  WHERE ra.request_id = p_request_id
    AND ra.status = 'accepted';
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_request_accepted_donors(BIGINT) TO authenticated;

-- 3. Ensure notifications & donations are in supabase_realtime publication
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.donations;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
