-- Migration 008: Fix infinite recursion between blood_requests and request_alerts RLS policies
-- Both requests_select_open_or_own (on blood_requests) and alerts_select_participant (on request_alerts)
-- previously queried each other under RLS, causing:
--   "infinite recursion detected in policy for relation \"blood_requests\""

CREATE OR REPLACE FUNCTION public.is_request_alert_donor(p_request_id BIGINT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.request_alerts ra
    WHERE ra.request_id = p_request_id
      AND ra.donor_id = public.current_app_user_id()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_blood_request_owner(p_request_id BIGINT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.blood_requests r
    WHERE r.id = p_request_id
      AND r.requester_id = public.current_app_user_id()
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_request_alert_donor(BIGINT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_blood_request_owner(BIGINT) TO authenticated;

DROP POLICY IF EXISTS "requests_select_open_or_own" ON public.blood_requests;
CREATE POLICY "requests_select_open_or_own" ON public.blood_requests
  FOR SELECT TO anon, authenticated
  USING (
    status = 'open'
    OR requester_id = public.current_app_user_id()
    OR public.is_admin()
    OR public.is_request_alert_donor(id)
  );

DROP POLICY IF EXISTS "alerts_select_participant" ON public.request_alerts;
CREATE POLICY "alerts_select_participant" ON public.request_alerts
  FOR SELECT TO authenticated
  USING (
    donor_id = public.current_app_user_id()
    OR public.is_blood_request_owner(request_id)
    OR public.is_admin()
  );
