-- Migration 007: Ensure authenticated users always sync to public.users & public.requesters
-- 1. Allow authenticated users to insert their own public.users row if trigger didn't run
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'users' AND policyname = 'users_insert_own'
  ) THEN
    CREATE POLICY "users_insert_own" ON public.users
      FOR INSERT TO authenticated
      WITH CHECK (auth_uid = auth.uid());
  END IF;
END $$;

-- 2. RPC to safely sync/link the currently authenticated Supabase Auth user into public.users
CREATE OR REPLACE FUNCTION public.ensure_app_user()
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_auth RECORD;
  v_user public.users;
  v_name TEXT;
  v_phone TEXT;
  v_lang TEXT;
  v_show_phone BOOLEAN;
  v_existing_id BIGINT;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_user FROM public.users WHERE auth_uid = v_uid LIMIT 1;
  IF v_user.id IS NOT NULL THEN
    INSERT INTO public.requesters (user_id) VALUES (v_user.id) ON CONFLICT (user_id) DO NOTHING;
    RETURN v_user;
  END IF;

  SELECT id, email, raw_user_meta_data, email_confirmed_at
  INTO v_auth
  FROM auth.users
  WHERE id = v_uid
  LIMIT 1;

  IF v_auth.id IS NULL THEN
    RETURN NULL;
  END IF;

  v_name := coalesce(
    NULLIF(trim(coalesce(v_auth.raw_user_meta_data->>'name', '')), ''),
    NULLIF(split_part(coalesce(v_auth.email, ''), '@', 1), ''),
    'Donor'
  );
  v_phone := NULLIF(trim(coalesce(v_auth.raw_user_meta_data->>'phone', '')), '');
  v_lang := CASE WHEN v_auth.raw_user_meta_data->>'preferred_language' = 'bn' THEN 'bn' ELSE 'en' END;
  v_show_phone := CASE
    WHEN lower(coalesce(v_auth.raw_user_meta_data->>'show_phone', 'true')) IN ('false', '0', 'no') THEN FALSE
    ELSE TRUE
  END;

  IF v_phone IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.phone = v_phone
      AND u.auth_uid IS DISTINCT FROM v_uid
      AND (v_auth.email IS NULL OR lower(coalesce(u.email, '')) <> lower(v_auth.email))
  ) THEN
    v_phone := NULL;
  END IF;

  IF v_auth.email IS NOT NULL THEN
    SELECT id INTO v_existing_id
    FROM public.users
    WHERE lower(email) = lower(v_auth.email)
    LIMIT 1;
  END IF;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.users SET
      auth_uid = v_uid,
      name = COALESCE(NULLIF(public.users.name, ''), v_name),
      name_masked = COALESCE(NULLIF(public.users.name_masked, ''), public.mask_name_safe(v_name)),
      phone = COALESCE(public.users.phone, v_phone),
      email_verified_at = COALESCE(v_auth.email_confirmed_at, public.users.email_verified_at),
      is_verified_user = (public.users.is_verified_user OR v_auth.email_confirmed_at IS NOT NULL),
      last_login_at = NOW()
    WHERE id = v_existing_id
    RETURNING * INTO v_user;
  ELSE
    INSERT INTO public.users (
      auth_uid, name, name_masked, email, phone,
      email_verified_at, is_verified_user, show_phone, preferred_language, last_login_at
    )
    VALUES (
      v_uid,
      v_name,
      public.mask_name_safe(v_name),
      v_auth.email,
      v_phone,
      v_auth.email_confirmed_at,
      (v_auth.email_confirmed_at IS NOT NULL),
      v_show_phone,
      v_lang,
      NOW()
    )
    ON CONFLICT (auth_uid) DO UPDATE SET
      email = COALESCE(EXCLUDED.email, public.users.email),
      email_verified_at = COALESCE(EXCLUDED.email_verified_at, public.users.email_verified_at),
      is_verified_user = (public.users.is_verified_user OR EXCLUDED.email_confirmed_at IS NOT NULL),
      last_login_at = NOW()
    RETURNING * INTO v_user;
  END IF;

  IF v_user.id IS NOT NULL THEN
    INSERT INTO public.requesters (user_id) VALUES (v_user.id) ON CONFLICT (user_id) DO NOTHING;
  END IF;

  RETURN v_user;
END;
$$;

GRANT EXECUTE ON FUNCTION public.ensure_app_user() TO authenticated;

-- 3. Backfill any existing auth.users that do not yet have a linked public.users row
DO $$
DECLARE
  r RECORD;
  v_name TEXT;
  v_phone TEXT;
  v_user_id BIGINT;
BEGIN
  FOR r IN
    SELECT au.id, au.email, au.raw_user_meta_data, au.email_confirmed_at
    FROM auth.users au
    LEFT JOIN public.users pu ON pu.auth_uid = au.id
    WHERE pu.id IS NULL
  LOOP
    v_name := coalesce(
      NULLIF(trim(coalesce(r.raw_user_meta_data->>'name', '')), ''),
      NULLIF(split_part(coalesce(r.email, ''), '@', 1), ''),
      'Donor'
    );
    v_phone := NULLIF(trim(coalesce(r.raw_user_meta_data->>'phone', '')), '');
    IF v_phone IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.phone = v_phone
        AND (r.email IS NULL OR lower(coalesce(u.email, '')) <> lower(r.email))
    ) THEN
      v_phone := NULL;
    END IF;

    v_user_id := NULL;
    IF r.email IS NOT NULL THEN
      SELECT id INTO v_user_id FROM public.users WHERE lower(email) = lower(r.email) LIMIT 1;
    END IF;

    IF v_user_id IS NOT NULL THEN
      UPDATE public.users SET
        auth_uid = r.id,
        email_verified_at = COALESCE(r.email_confirmed_at, email_verified_at),
        is_verified_user = (is_verified_user OR r.email_confirmed_at IS NOT NULL)
      WHERE id = v_user_id;
    ELSE
      INSERT INTO public.users (
        auth_uid, name, name_masked, email, phone,
        email_verified_at, is_verified_user, show_phone, preferred_language
      )
      VALUES (
        r.id,
        v_name,
        public.mask_name_safe(v_name),
        r.email,
        v_phone,
        r.email_confirmed_at,
        (r.email_confirmed_at IS NOT NULL),
        TRUE,
        CASE WHEN r.raw_user_meta_data->>'preferred_language' = 'bn' THEN 'bn' ELSE 'en' END
      )
      ON CONFLICT (auth_uid) DO NOTHING
      RETURNING id INTO v_user_id;
    END IF;

    IF v_user_id IS NOT NULL THEN
      INSERT INTO public.requesters (user_id) VALUES (v_user_id) ON CONFLICT (user_id) DO NOTHING;
    END IF;
  END LOOP;
END $$;
