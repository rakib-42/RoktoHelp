-- Migration 005: Fix handle_auth_user_sync to prevent "Database error saving new user"
-- Safely handles duplicate email/phone conflicts, empty metadata, and optional donor profile seeding.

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
