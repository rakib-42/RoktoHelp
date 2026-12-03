// Cloudflare Pages Function: GET /api/v1/health
export async function onRequestGet(context) {
  return new Response(
    JSON.stringify({
      ok: true,
      service: 'RoktoHelp Cloudflare Pages',
      supabaseConfigured: Boolean(context.env.SUPABASE_URL),
      emailConfigured: Boolean(context.env.RESEND_API_KEY),
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}
