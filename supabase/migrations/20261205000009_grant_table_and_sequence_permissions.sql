-- Migration 009: Ensure anon & authenticated roles have table/sequence privileges
-- RLS policies enforce row-level access, but PostgreSQL also requires table-level
-- GRANTs and sequence USAGE privileges (for BIGSERIAL primary keys).

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Public read access for anon (filtered by RLS on blood_requests, etc.)
GRANT SELECT ON TABLE
  public.blood_groups,
  public.blood_group_compatibility,
  public.areas,
  public.hospitals,
  public.blood_requests,
  public.system_settings
TO anon;

-- Authenticated access (all tables in public have RLS enabled)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
