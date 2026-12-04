-- RoktoHelp PostgreSQL Functions, Triggers, and Privacy-Safe RPCs
-- Migration 003: Auth sync, automatic notifications, and safe donor search

CREATE OR REPLACE FUNCTION public.mask_name_safe(full_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  parts TEXT[];
  res TEXT := '';
  p TEXT;
BEGIN
  parts := regexp_split_to_array(trim(coalesce(full_name, 'Donor')), '\s+');
  FOREACH p IN ARRAY parts LOOP
    IF char_length(p) <= 1 THEN
      res := res || p || ' ';
    ELSE
      res := res || left(p, 1) || repeat('*', least(char_length(p) - 1, 4)) || ' ';
    END IF;
  END LOOP;
  RETURN trim(res);
END;
$$;

-- Sync Supabase Auth users into public.users & public.requesters
CREATE OR REPLACE FUNCTION public.handle_auth_user_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_phone TEXT;
  v_lang TEXT;
  v_show_phone BOOLEAN;
  v_user_id BIGINT;
  v_existing_id BIGINT;
  v_area_id BIGINT;
  v_lat DOUBLE PRECISION;
  v_lng DOUBLE PRECISION;
  v_blood_group TEXT;
  v_gender TEXT;
  v_dob DATE;
BEGIN
  v_name := coalesce(
    NULLIF(trim(coalesce(NEW.raw_user_meta_data->>'name', '')), ''),
    NULLIF(split_part(coalesce(NEW.email, ''), '@', 1), ''),
    'Donor'
  );
  v_phone := NULLIF(trim(coalesce(NEW.raw_user_meta_data->>'phone', '')), '');
  v_lang := CASE WHEN NEW.raw_user_meta_data->>'preferred_language' = 'bn' THEN 'bn' ELSE 'en' END;
  v_show_phone := CASE
    WHEN lower(coalesce(NEW.raw_user_meta_data->>'show_phone', 'true')) IN ('false', '0', 'no') THEN FALSE
    ELSE TRUE
  END;

  IF v_phone IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.phone = v_phone
      AND u.auth_uid IS DISTINCT FROM NEW.id
      AND (NEW.email IS NULL OR lower(coalesce(u.email, '')) <> lower(NEW.email))
  ) THEN
    v_phone := NULL;
  END IF;

  IF NEW.email IS NOT NULL THEN
    SELECT id INTO v_existing_id
    FROM public.users
    WHERE lower(email) = lower(NEW.email)
    LIMIT 1;
  END IF;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.users SET
      auth_uid = NEW.id,
      name = COALESCE(NULLIF(public.users.name, ''), v_name),
      name_masked = COALESCE(NULLIF(public.users.name_masked, ''), public.mask_name_safe(v_name)),
      phone = COALESCE(public.users.phone, v_phone),
      email_verified_at = COALESCE(NEW.email_confirmed_at, public.users.email_verified_at),
      is_verified_user = (public.users.is_verified_user OR NEW.email_confirmed_at IS NOT NULL),
      last_login_at = NOW()
    WHERE id = v_existing_id
    RETURNING id INTO v_user_id;
  ELSE
    INSERT INTO public.users (
      auth_uid, name, name_masked, email, phone,
      email_verified_at, is_verified_user, show_phone, preferred_language, last_login_at
    )
    VALUES (
      NEW.id,
      v_name,
      public.mask_name_safe(v_name),
      NEW.email,
      v_phone,
      NEW.email_confirmed_at,
      (NEW.email_confirmed_at IS NOT NULL),
      v_show_phone,
      v_lang,
      NOW()
    )
    ON CONFLICT (auth_uid) DO UPDATE SET
      email = COALESCE(EXCLUDED.email, public.users.email),
      email_verified_at = COALESCE(EXCLUDED.email_verified_at, public.users.email_verified_at),
      is_verified_user = (public.users.is_verified_user OR EXCLUDED.email_verified_at IS NOT NULL),
      last_login_at = NOW()
    RETURNING id INTO v_user_id;
  END IF;

  INSERT INTO public.requesters (user_id) VALUES (v_user_id) ON CONFLICT (user_id) DO NOTHING;

  IF NULLIF(trim(coalesce(NEW.raw_user_meta_data->>'blood_group', '')), '') IS NOT NULL THEN
    BEGIN
      v_blood_group := NEW.raw_user_meta_data->>'blood_group';
      v_gender := CASE
        WHEN NEW.raw_user_meta_data->>'gender' IN ('male', 'female', 'other') THEN NEW.raw_user_meta_data->>'gender'
        ELSE 'male'
      END;
      BEGIN
        v_dob := (NEW.raw_user_meta_data->>'date_of_birth')::DATE;
      EXCEPTION WHEN OTHERS THEN
        v_dob := DATE '1998-01-01';
      END;

      SELECT id, latitude, longitude INTO v_area_id, v_lat, v_lng
      FROM public.areas
      WHERE id = NULLIF(NEW.raw_user_meta_data->>'area_id', '')::BIGINT
      LIMIT 1;

      IF v_area_id IS NULL THEN
        SELECT id, latitude, longitude INTO v_area_id, v_lat, v_lng
        FROM public.areas
        ORDER BY id ASC
        LIMIT 1;
      END IF;

      IF v_area_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.blood_groups WHERE code = v_blood_group) THEN
        INSERT INTO public.donors (
          user_id, blood_group, date_of_birth, gender, area_id,
          manual_location, lat_fuzzed, lng_fuzzed
        )
        VALUES (
          v_user_id,
          v_blood_group,
          COALESCE(v_dob, DATE '1998-01-01'),
          v_gender,
          v_area_id,
          NULLIF(trim(coalesce(NEW.raw_user_meta_data->>'manual_location', '')), ''),
          COALESCE(v_lat, 23.8103) + ((random() - 0.5) * 0.008),
          COALESCE(v_lng, 90.4125) + ((random() - 0.5) * 0.008)
        )
        ON CONFLICT (user_id) DO NOTHING;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'handle_auth_user_sync failed for %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_or_updated ON auth.users;
CREATE TRIGGER on_auth_user_created_or_updated
  AFTER INSERT OR UPDATE OF email_confirmed_at, email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_sync();

-- Notification Trigger 1: New Blood Request Alert -> Notify Donor
CREATE OR REPLACE FUNCTION public.notify_on_request_alert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req RECORD;
BEGIN
  SELECT r.blood_group, r.urgency, coalesce(h.name, r.location_label, 'Nearby Hospital') AS place
  INTO v_req
  FROM public.blood_requests r
  LEFT JOIN public.hospitals h ON h.id = r.hospital_id
  WHERE r.id = NEW.request_id;

  INSERT INTO public.notifications (user_id, type, channel, request_id, alert_id, title, body)
  VALUES (
    NEW.donor_id,
    'alert',
    'in_app',
    NEW.request_id,
    NEW.id,
    format('Urgent %s Blood Needed (%s)', v_req.blood_group, upper(v_req.urgency)),
    format('A patient at %s needs %s blood. Open RoktoHelp to accept or decline.', v_req.place, v_req.blood_group)
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_request_alert ON public.request_alerts;
CREATE TRIGGER trg_notify_on_request_alert
  AFTER INSERT ON public.request_alerts
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_request_alert();

-- Notification Trigger 2: Donor Response (Accepted/Declined) -> Notify Requester
CREATE OR REPLACE FUNCTION public.notify_on_donor_response()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req RECORD;
  v_donor_name TEXT;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status NOT IN ('accepted', 'declined') THEN
    RETURN NEW;
  END IF;

  SELECT r.requester_id, r.blood_group INTO v_req
  FROM public.blood_requests r WHERE r.id = NEW.request_id;

  SELECT name_masked INTO v_donor_name FROM public.users WHERE id = NEW.donor_id;

  INSERT INTO public.notifications (user_id, type, channel, request_id, alert_id, title, body)
  VALUES (
    v_req.requester_id,
    'donor_response',
    'in_app',
    NEW.request_id,
    NEW.id,
    CASE WHEN NEW.status = 'accepted'
      THEN format('Donor Accepted (%s)', v_req.blood_group)
      ELSE format('Donor Declined (%s)', v_req.blood_group)
    END,
    CASE WHEN NEW.status = 'accepted'
      THEN format('%s accepted your %s blood request. Secure chat is now open.', coalesce(v_donor_name, 'A donor'), v_req.blood_group)
      ELSE format('%s could not accept your %s blood request.', coalesce(v_donor_name, 'A donor'), v_req.blood_group)
    END
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_donor_response ON public.request_alerts;
CREATE TRIGGER trg_notify_on_donor_response
  AFTER UPDATE OF status ON public.request_alerts
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_donor_response();

-- Notification Trigger 3: New Chat Message -> Notify Other Participant
CREATE OR REPLACE FUNCTION public.notify_on_chat_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient_id BIGINT;
  v_sender_masked TEXT;
BEGIN
  SELECT CASE
    WHEN NEW.sender_role = 'donor' THEN r.requester_id
    ELSE ra.donor_id
  END
  INTO v_recipient_id
  FROM public.request_alerts ra
  JOIN public.blood_requests r ON r.id = ra.request_id
  WHERE ra.id = NEW.alert_id;

  IF v_recipient_id IS NULL OR v_recipient_id = NEW.sender_id THEN
    RETURN NEW;
  END IF;

  SELECT name_masked INTO v_sender_masked FROM public.users WHERE id = NEW.sender_id;

  INSERT INTO public.notifications (user_id, type, channel, request_id, alert_id, title, body)
  VALUES (
    v_recipient_id,
    'message',
    'in_app',
    NEW.request_id,
    NEW.alert_id,
    format('New message from %s', coalesce(v_sender_masked, 'Participant')),
    left(NEW.message_text, 120)
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_chat_message ON public.chat_messages;
CREATE TRIGGER trg_notify_on_chat_message
  AFTER INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_chat_message();

-- Privacy-Safe Donor Search RPC (enforces Girls Shield, eligibility & fuzzed coords)
CREATE OR REPLACE FUNCTION public.search_donors_safe(
  p_blood_group TEXT DEFAULT NULL,
  p_lat DOUBLE PRECISION DEFAULT 23.8103,
  p_lng DOUBLE PRECISION DEFAULT 90.4125,
  p_radius_km DOUBLE PRECISION DEFAULT 25
)
RETURNS TABLE (
  donor_id BIGINT,
  name_masked TEXT,
  blood_group TEXT,
  gender TEXT,
  area_name TEXT,
  lat_fuzzed DOUBLE PRECISION,
  lng_fuzzed DOUBLE PRECISION,
  distance_km DOUBLE PRECISION,
  rank_score DOUBLE PRECISION,
  successful_donations INTEGER,
  verified_group_badge BOOLEAN,
  is_eligible BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    d.user_id AS donor_id,
    u.name_masked,
    d.blood_group,
    d.gender,
    coalesce(d.manual_location, a.name, 'Bangladesh') AS area_name,
    d.lat_fuzzed,
    d.lng_fuzzed,
    round((6371 * acos(least(1.0, greatest(-1.0,
      cos(radians(p_lat)) * cos(radians(d.lat_fuzzed)) * cos(radians(d.lng_fuzzed) - radians(p_lng)) +
      sin(radians(p_lat)) * sin(radians(d.lat_fuzzed))
    ))))::numeric, 1)::double precision AS distance_km,
    d.rank_score,
    d.successful_donations,
    d.verified_group_badge,
    (
      d.last_donation_date IS NULL
      OR (d.gender = 'female' AND d.last_donation_date <= CURRENT_DATE - INTERVAL '120 days')
      OR (d.gender <> 'female' AND d.last_donation_date <= CURRENT_DATE - INTERVAL '90 days')
    ) AS is_eligible
  FROM public.donors d
  JOIN public.users u ON u.id = d.user_id
  LEFT JOIN public.areas a ON a.id = d.area_id
  WHERE u.status = 'active'
    AND d.availability_status = 'available'
    AND d.hidden_from_search = FALSE
    -- Girls Shield: female donors are only visible to authenticated users
    AND (d.gender <> 'female' OR auth.uid() IS NOT NULL)
    AND (
      p_blood_group IS NULL
      OR p_blood_group = ''
      OR EXISTS (
        SELECT 1 FROM public.blood_group_compatibility c
        WHERE c.donor_group = d.blood_group AND c.recipient_group = p_blood_group
      )
    )
    AND (6371 * acos(least(1.0, greatest(-1.0,
      cos(radians(p_lat)) * cos(radians(d.lat_fuzzed)) * cos(radians(d.lng_fuzzed) - radians(p_lng)) +
      sin(radians(p_lat)) * sin(radians(d.lat_fuzzed))
    )))) <= p_radius_km
  ORDER BY distance_km ASC, d.rank_score DESC
  LIMIT 50;
$$;

-- Public aggregate stats RPC
CREATE OR REPLACE FUNCTION public.get_public_stats()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'activeDonors', (SELECT count(*) FROM public.donors d JOIN public.users u ON u.id = d.user_id WHERE u.status = 'active' AND d.availability_status = 'available'),
    'openRequests', (SELECT count(*) FROM public.blood_requests WHERE status = 'open'),
    'completedDonations', (SELECT count(*) FROM public.donations WHERE status = 'confirmed'),
    'verifiedHospitals', (SELECT count(*) FROM public.hospitals WHERE is_verified = TRUE)
  );
$$;

-- Safe Leaderboard RPC
CREATE OR REPLACE FUNCTION public.get_leaderboard_safe()
RETURNS TABLE (
  donor_id BIGINT,
  name_masked TEXT,
  blood_group TEXT,
  successful_donations INTEGER,
  rank_score DOUBLE PRECISION,
  verified_group_badge BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    d.user_id AS donor_id,
    u.name_masked,
    d.blood_group,
    d.successful_donations,
    d.rank_score,
    d.verified_group_badge
  FROM public.donors d
  JOIN public.users u ON u.id = d.user_id
  WHERE u.status = 'active'
  ORDER BY d.successful_donations DESC, d.rank_score DESC
  LIMIT 20;
$$;
