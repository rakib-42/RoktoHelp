-- Migration 013: Fix chat_messages RLS policies & add server-derived send_chat_message RPC

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON public.chat_messages TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- 1. Security-definer helper for chat_messages RLS
CREATE OR REPLACE FUNCTION public.can_access_alert_chat(
  p_alert_id BIGINT,
  p_request_id BIGINT DEFAULT NULL,
  p_sender_role TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  v_actor := public.current_app_user_id();
  IF v_actor IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.request_alerts ra
    JOIN public.blood_requests r ON r.id = ra.request_id
    WHERE ra.id = p_alert_id
      AND (p_request_id IS NULL OR ra.request_id = p_request_id)
      AND ra.status = 'accepted'
      AND (
        (
          ra.donor_id = v_actor
          AND (p_sender_role IS NULL OR p_sender_role = 'donor')
        )
        OR (
          r.requester_id = v_actor
          AND (p_sender_role IS NULL OR p_sender_role = 'requester')
        )
      )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_access_alert_chat(BIGINT, BIGINT, TEXT) TO authenticated;

-- 2. Strict RLS policies on chat_messages (SELECT & INSERT only; UPDATE/DELETE denied by default)
DROP POLICY IF EXISTS "chat_select_authorized_only" ON public.chat_messages;
CREATE POLICY "chat_select_authorized_only" ON public.chat_messages
  FOR SELECT TO authenticated
  USING (public.can_access_alert_chat(alert_id, NULL, NULL));

DROP POLICY IF EXISTS "chat_insert_authorized_only" ON public.chat_messages;
CREATE POLICY "chat_insert_authorized_only" ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND sender_id = public.current_app_user_id()
    AND public.can_access_alert_chat(alert_id, request_id, sender_role)
  );

-- 3. Server-verified RPC for sending chat messages (never trusts frontend sender_id or sender_role)
CREATE OR REPLACE FUNCTION public.send_chat_message(
  p_alert_id BIGINT,
  p_message_text TEXT
)
RETURNS public.chat_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor BIGINT;
  v_clean TEXT := trim(COALESCE(p_message_text, ''));
  v_alert RECORD;
  v_sender_role TEXT;
  v_msg public.chat_messages%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Session expired or not authenticated. Please sign in again.';
  END IF;

  IF char_length(v_clean) < 1 OR char_length(v_clean) > 1000 THEN
    RAISE EXCEPTION 'Message must be between 1 and 1000 characters.';
  END IF;

  v_actor := public.current_app_user_id();
  IF v_actor IS NULL THEN
    SELECT (public.ensure_app_user()).id INTO v_actor;
  END IF;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'User profile not found or inactive.';
  END IF;

  SELECT
    ra.id AS alert_id,
    ra.request_id,
    ra.donor_id,
    ra.status,
    r.requester_id
  INTO v_alert
  FROM public.request_alerts ra
  JOIN public.blood_requests r ON r.id = ra.request_id
  WHERE ra.id = p_alert_id;

  IF v_alert.alert_id IS NULL THEN
    RAISE EXCEPTION 'Chat channel not found.';
  END IF;

  IF v_alert.status <> 'accepted' THEN
    RAISE EXCEPTION 'Encrypted chat opens only after the donor accepts the request.';
  END IF;

  IF v_alert.donor_id = v_actor THEN
    v_sender_role := 'donor';
  ELSIF v_alert.requester_id = v_actor THEN
    v_sender_role := 'requester';
  ELSE
    RAISE EXCEPTION 'You are not authorized to send messages in this conversation.';
  END IF;

  INSERT INTO public.chat_messages (
    alert_id,
    request_id,
    sender_id,
    sender_role,
    message_text
  )
  VALUES (
    v_alert.alert_id,
    v_alert.request_id,
    v_actor,
    v_sender_role,
    v_clean
  )
  RETURNING * INTO v_msg;

  RETURN v_msg;
END;
$$;

GRANT EXECUTE ON FUNCTION public.send_chat_message(BIGINT, TEXT) TO authenticated;

-- 4. Ensure chat_messages is in supabase_realtime publication
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
