-- Migration 016: Fix get_leaderboard_safe() to return all active users with full fields needed by the UI

DROP FUNCTION IF EXISTS public.get_leaderboard_safe();

CREATE OR REPLACE FUNCTION public.get_leaderboard_safe()
RETURNS TABLE (
  donor_id BIGINT,
  name_masked TEXT,
  blood_group TEXT,
  gender TEXT,
  area_name TEXT,
  area_name_bn TEXT,
  successful_donations INTEGER,
  rank_score DOUBLE PRECISION,
  verification_level INTEGER,
  is_verified_user BOOLEAN,
  verified_group_badge BOOLEAN,
  warnings_count INTEGER,
  is_donor BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    u.id AS donor_id,
    u.name_masked,
    COALESCE(d.blood_group, '—') AS blood_group,
    COALESCE(d.gender, 'other') AS gender,
    COALESCE(a.name, 'Bangladesh') AS area_name,
    COALESCE(a.name_bn, 'বাংলাদেশ') AS area_name_bn,
    COALESCE(d.successful_donations, 0) AS successful_donations,
    COALESCE(d.rank_score, 0)::DOUBLE PRECISION AS rank_score,
    COALESCE(d.verification_level, 1) AS verification_level,
    u.is_verified_user,
    COALESCE(d.verified_group_badge, FALSE) AS verified_group_badge,
    COALESCE(u.warnings_count, 0) AS warnings_count,
    (d.user_id IS NOT NULL) AS is_donor
  FROM public.users u
  LEFT JOIN public.donors d ON d.user_id = u.id
  LEFT JOIN public.areas a ON a.id = d.area_id
  WHERE u.status = 'active'
  ORDER BY
    (d.user_id IS NOT NULL) DESC,
    COALESCE(d.successful_donations, 0) DESC,
    COALESCE(d.rank_score, 0) DESC,
    u.id ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_leaderboard_safe() TO anon, authenticated;
