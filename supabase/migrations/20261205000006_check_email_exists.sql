-- Migration 006: Safe email-existence check RPC to prevent duplicate registrations & extra verification emails

CREATE OR REPLACE FUNCTION public.check_email_exists(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_email TEXT;
BEGIN
  v_email := lower(trim(coalesce(p_email, '')));
  IF v_email = '' THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM auth.users WHERE lower(email) = v_email
  ) OR EXISTS (
    SELECT 1 FROM public.users WHERE lower(email) = v_email AND status <> 'deleted'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_email_exists(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_email_exists(TEXT) TO anon, authenticated;
