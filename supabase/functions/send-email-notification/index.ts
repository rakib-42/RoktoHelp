// Supabase Edge Function: send-email-notification
// Delivers transactional emails via Resend API for blood requests, donor responses, and chat messages.
// Secrets required (set via `supabase secrets set`):
//   RESEND_API_KEY, EMAIL_FROM, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildNotificationEmail(type: string, title: string, body: string, appUrl: string) {
  const badgeMap: Record<string, { label: string; color: string }> = {
    alert: { label: 'URGENT BLOOD REQUEST', color: '#e11d48' },
    donor_response: { label: 'DONOR RESPONSE', color: '#0b6e5c' },
    message: { label: 'NEW SECURE MESSAGE', color: '#2563eb' },
  };
  const badge = badgeMap[type] || { label: 'ROKTOLINK NOTIFICATION', color: '#0f172a' };

  const html = `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;color:#0f172a;">
      <div style="margin-bottom:16px;">
        <strong style="font-size:18px;letter-spacing:-0.02em;">Rakto<span style="color:#e11d48;">Link</span></strong>
      </div>
      <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:${badge.color};letter-spacing:0.06em;">${badge.label}</p>
      <h2 style="margin:0 0 12px;font-size:20px;">${escapeHtml(title)}</h2>
      <p style="margin:0 0 20px;font-size:14px;color:#475569;line-height:1.6;">${escapeHtml(body)}</p>
      <a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:10px 18px;background:#e11d48;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;font-size:14px;">
        Open RaktoLink
      </a>
      <p style="margin:20px 0 0;font-size:12px;color:#94a3b8;">
        You received this email because you have an active account on RaktoLink.
      </p>
    </div>
  `.trim();

  const text = `${badge.label}\n\n${title}\n\n${body}\n\nOpen RaktoLink: ${appUrl}`;
  return { subject: `[RaktoLink] ${title}`, html, text };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const emailFrom = Deno.env.get('EMAIL_FROM') || 'RaktoLink <noreply@roktolink.org>';
    const appUrl = Deno.env.get('APP_URL') || 'https://roktolink.org';

    if (!supabaseUrl || !serviceRoleKey || !resendApiKey) {
      return new Response(JSON.stringify({ error: 'Server email configuration incomplete' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const authHeader = req.headers.get('Authorization') || '';
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // Verify caller JWT
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !authData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { recipientUserId, type, title, body, notificationId } = await req.json();
    if (!recipientUserId || !title || !body) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: recipient, error: userErr } = await supabaseAdmin
      .from('users')
      .select('id, email, status')
      .eq('id', Number(recipientUserId))
      .single();

    if (userErr || !recipient?.email || recipient.status !== 'active') {
      return new Response(JSON.stringify({ sent: false, reason: 'No active recipient email' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const emailContent = buildNotificationEmail(type || 'system', title, body, appUrl);

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [recipient.email],
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      }),
    });

    if (!resendRes.ok) {
      const errText = await resendRes.text();
      return new Response(JSON.stringify({ error: `Resend API error: ${errText}` }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (notificationId) {
      await supabaseAdmin
        .from('notifications')
        .update({ email_dispatched_at: new Date().toISOString() })
        .eq('id', Number(notificationId));
    }

    return new Response(JSON.stringify({ sent: true, provider: 'resend' }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message || 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
