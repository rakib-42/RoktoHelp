// Cloudflare Pages Function: POST /api/v1/notify-email
// Securely dispatches Resend notification emails using server-side secrets (never exposed to browser).

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function onRequestPost(context) {
  const { request, env } = context;

  const supabaseUrl = env.SUPABASE_URL;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const resendApiKey = env.RESEND_API_KEY;
  const emailFrom = env.EMAIL_FROM || 'RoktoHelp <noreply@roktohelp.org>';
  const appUrl = env.APP_URL || new URL(request.url).origin;

  if (!supabaseUrl || !serviceRoleKey || !resendApiKey) {
    return new Response(JSON.stringify({ error: 'Server secrets not configured' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Verify caller's Supabase JWT via Supabase Auth API
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      Authorization: authHeader,
      apikey: serviceRoleKey,
    },
  });
  if (!userRes.ok) {
    return new Response(JSON.stringify({ error: 'Invalid or expired session' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const body = await request.json().catch(() => null);
  if (!body || !body.recipientUserId || !body.title || !body.body) {
    return new Response(JSON.stringify({ error: 'recipientUserId, title, and body are required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Fetch recipient email using service_role key (server-side only)
  const recipientRes = await fetch(
    `${supabaseUrl}/rest/v1/users?id=eq.${encodeURIComponent(body.recipientUserId)}&select=id,email,status&limit=1`,
    {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    }
  );
  const rows = await recipientRes.json().catch(() => []);
  const recipient = rows?.[0];
  if (!recipient?.email || recipient.status !== 'active') {
    return new Response(JSON.stringify({ sent: false, reason: 'No active recipient email' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const html = `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;color:#0f172a;">
      <strong style="font-size:18px;">Rakto<span style="color:#e11d48;">Link</span></strong>
      <h2 style="margin:12px 0;font-size:20px;">${escapeHtml(body.title)}</h2>
      <p style="margin:0 0 20px;font-size:14px;color:#475569;line-height:1.6;">${escapeHtml(body.body)}</p>
      <a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:10px 18px;background:#e11d48;color:#fff;text-decoration:none;border-radius:10px;font-weight:600;font-size:14px;">Open RoktoHelp</a>
    </div>
  `.trim();

  const resendRes = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: emailFrom,
      to: [recipient.email],
      subject: `[RoktoHelp] ${body.title}`,
      html,
      text: `${body.title}\n\n${body.body}\n\nOpen: ${appUrl}`,
    }),
  });

  if (!resendRes.ok) {
    const errText = await resendRes.text().catch(() => '');
    return new Response(JSON.stringify({ error: `Resend failed: ${errText}` }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ sent: true, provider: 'resend' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
