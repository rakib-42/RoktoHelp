-- RoktoHelp Row Level Security (RLS) Policies
-- Migration 002: Enforce strict access control on every sensitive table

-- Helper functions (SECURITY DEFINER so RLS policies don't recurse)
CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.users WHERE auth_uid = auth.uid() AND status = 'active' LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admins a
    JOIN public.users u ON u.id = a.user_id
    WHERE u.auth_uid = auth.uid() AND u.status = 'active'
  );
$$;

-- Enable RLS on ALL tables
ALTER TABLE public.blood_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blood_group_compatibility ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requesters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blood_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.penalties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direct_notify_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.untrust_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_verifications ENABLE ROW LEVEL SECURITY;

-- 1. Reference Tables (Public Read, Admin Write)
CREATE POLICY "ref_blood_groups_read" ON public.blood_groups FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "ref_compat_read" ON public.blood_group_compatibility FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "ref_areas_read" ON public.areas FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "ref_hospitals_read" ON public.hospitals FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "ref_hospitals_admin_write" ON public.hospitals FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 2. Users (Strict PII Protection: only own profile or admin)
CREATE POLICY "users_select_own" ON public.users
  FOR SELECT TO authenticated
  USING (auth_uid = auth.uid() OR public.is_admin());

CREATE POLICY "users_update_own" ON public.users
  FOR UPDATE TO authenticated
  USING (auth_uid = auth.uid() OR public.is_admin())
  WITH CHECK (auth_uid = auth.uid() OR public.is_admin());

CREATE POLICY "users_delete_own" ON public.users
  FOR DELETE TO authenticated
  USING (auth_uid = auth.uid() OR public.is_admin());

-- 3. Donors (Strict owner/admin access; public discovery uses search_donors_safe RPC)
CREATE POLICY "donors_select_own" ON public.donors
  FOR SELECT TO authenticated
  USING (user_id = public.current_app_user_id() OR public.is_admin());

CREATE POLICY "donors_insert_own" ON public.donors
  FOR INSERT TO authenticated
  WITH CHECK (user_id = public.current_app_user_id() OR public.is_admin());

CREATE POLICY "donors_update_own" ON public.donors
  FOR UPDATE TO authenticated
  USING (user_id = public.current_app_user_id() OR public.is_admin())
  WITH CHECK (user_id = public.current_app_user_id() OR public.is_admin());

-- 4. Requesters & Admins
CREATE POLICY "requesters_select_own" ON public.requesters
  FOR SELECT TO authenticated
  USING (user_id = public.current_app_user_id() OR public.is_admin());

CREATE POLICY "requesters_insert_own" ON public.requesters
  FOR INSERT TO authenticated
  WITH CHECK (user_id = public.current_app_user_id() OR public.is_admin());

CREATE POLICY "admins_select_own" ON public.admins
  FOR SELECT TO authenticated
  USING (user_id = public.current_app_user_id() OR public.is_admin());

-- Helper functions (SECURITY DEFINER so RLS policies don't recurse)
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

-- 5. Blood Requests
CREATE POLICY "requests_select_open_or_own" ON public.blood_requests
  FOR SELECT TO anon, authenticated
  USING (
    status = 'open'
    OR requester_id = public.current_app_user_id()
    OR public.is_admin()
    OR public.is_request_alert_donor(id)
  );

CREATE POLICY "requests_insert_own" ON public.blood_requests
  FOR INSERT TO authenticated
  WITH CHECK (requester_id = public.current_app_user_id());

CREATE POLICY "requests_update_own_or_admin" ON public.blood_requests
  FOR UPDATE TO authenticated
  USING (requester_id = public.current_app_user_id() OR public.is_admin())
  WITH CHECK (requester_id = public.current_app_user_id() OR public.is_admin());

-- 6. Request Alerts (Only matched donor, request owner, or admin)
CREATE POLICY "alerts_select_participant" ON public.request_alerts
  FOR SELECT TO authenticated
  USING (
    donor_id = public.current_app_user_id()
    OR public.is_blood_request_owner(request_id)
    OR public.is_admin()
  );

CREATE POLICY "alerts_update_donor_or_admin" ON public.request_alerts
  FOR UPDATE TO authenticated
  USING (donor_id = public.current_app_user_id() OR public.is_admin())
  WITH CHECK (donor_id = public.current_app_user_id() OR public.is_admin());

-- 7. Alert Events
CREATE POLICY "alert_events_select_participant" ON public.alert_events
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.request_alerts ra
      JOIN public.blood_requests r ON r.id = ra.request_id
      WHERE ra.id = alert_events.alert_id
        AND (ra.donor_id = public.current_app_user_id() OR r.requester_id = public.current_app_user_id())
    )
    OR public.is_admin()
  );

-- 8. Donations (Only donor, requester, or admin)
CREATE POLICY "donations_select_participant" ON public.donations
  FOR SELECT TO authenticated
  USING (
    donor_id = public.current_app_user_id()
    OR EXISTS (
      SELECT 1 FROM public.blood_requests r
      WHERE r.id = donations.request_id AND r.requester_id = public.current_app_user_id()
    )
    OR public.is_admin()
  );

CREATE POLICY "donations_update_participant" ON public.donations
  FOR UPDATE TO authenticated
  USING (
    donor_id = public.current_app_user_id()
    OR EXISTS (
      SELECT 1 FROM public.blood_requests r
      WHERE r.id = donations.request_id AND r.requester_id = public.current_app_user_id()
    )
    OR public.is_admin()
  )
  WITH CHECK (
    donor_id = public.current_app_user_id()
    OR EXISTS (
      SELECT 1 FROM public.blood_requests r
      WHERE r.id = donations.request_id AND r.requester_id = public.current_app_user_id()
    )
    OR public.is_admin()
  );

-- 9. Chat Messages (STRICT: Only authorized donor & requester of an ACCEPTED alert)
CREATE POLICY "chat_select_authorized_only" ON public.chat_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.request_alerts ra
      JOIN public.blood_requests r ON r.id = ra.request_id
      WHERE ra.id = chat_messages.alert_id
        AND ra.status = 'accepted'
        AND (
          ra.donor_id = public.current_app_user_id()
          OR r.requester_id = public.current_app_user_id()
        )
    )
  );

CREATE POLICY "chat_insert_authorized_only" ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = public.current_app_user_id()
    AND EXISTS (
      SELECT 1
      FROM public.request_alerts ra
      JOIN public.blood_requests r ON r.id = ra.request_id
      WHERE ra.id = chat_messages.alert_id
        AND ra.request_id = chat_messages.request_id
        AND ra.status = 'accepted'
        AND (
          (ra.donor_id = public.current_app_user_id() AND chat_messages.sender_role = 'donor')
          OR (r.requester_id = public.current_app_user_id() AND chat_messages.sender_role = 'requester')
        )
    )
  );

-- 10. Notifications (Only recipient or admin)
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = public.current_app_user_id() OR public.is_admin());

CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = public.current_app_user_id())
  WITH CHECK (user_id = public.current_app_user_id());

-- 11. Penalties, Reports, Notify Logs, Audit Logs, System Settings
CREATE POLICY "penalties_select_own_or_admin" ON public.penalties
  FOR SELECT TO authenticated
  USING (donor_id = public.current_app_user_id() OR public.is_admin());

CREATE POLICY "penalties_all_admin" ON public.penalties
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "reports_insert_auth" ON public.reports
  FOR INSERT TO authenticated
  WITH CHECK (reporter_id = public.current_app_user_id());

CREATE POLICY "reports_select_own_or_admin" ON public.reports
  FOR SELECT TO authenticated
  USING (reporter_id = public.current_app_user_id() OR public.is_admin());

CREATE POLICY "reports_update_admin" ON public.reports
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "direct_notify_own" ON public.direct_notify_logs
  FOR SELECT TO authenticated
  USING (requester_id = public.current_app_user_id() OR donor_id = public.current_app_user_id() OR public.is_admin());

CREATE POLICY "untrust_insert_auth" ON public.untrust_reports
  FOR INSERT TO authenticated
  WITH CHECK (reporter_id = public.current_app_user_id());

CREATE POLICY "untrust_select_admin" ON public.untrust_reports
  FOR SELECT TO authenticated
  USING (public.is_admin());

CREATE POLICY "audit_select_admin" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin());

CREATE POLICY "settings_read_all" ON public.system_settings
  FOR SELECT TO anon, authenticated
  USING (true);

CREATE POLICY "settings_write_admin" ON public.system_settings
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "access_verifications_admin_only" ON public.access_verifications
  FOR SELECT TO authenticated
  USING (public.is_admin());
