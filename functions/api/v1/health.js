// Cloudflare Pages Function: GET /api/v1/health
export async function onRequestGet(context) {
  let supabaseHost = null;
  if (context.env.SUPABASE_URL) {
    try {
      supabaseHost = new URL(context.env.SUPABASE_URL).hostname;
    } catch {
      supabaseHost = 'invalid-url';
    }
  }
  return new Response(
    JSON.stringify({
      ok: true,
      service: 'RoktoHelp Cloudflare Pages',
      supabaseConfigured: Boolean(context.env.SUPABASE_URL),
      supabaseHost,
      anonKeyConfigured: Boolean(context.env.SUPABASE_ANON_KEY),
      serviceRoleConfigured: Boolean(context.env.SUPABASE_SERVICE_ROLE_KEY),
      emailConfigured: Boolean(context.env.RESEND_API_KEY),
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}
