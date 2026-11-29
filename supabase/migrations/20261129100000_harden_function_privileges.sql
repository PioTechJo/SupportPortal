-- SECURITY: Postgres grants EXECUTE on new functions to PUBLIC by default, and
-- Supabase exposes every public-schema function as an RPC endpoint, so the
-- publicly shipped anon key could call SECURITY DEFINER functions — including
-- execute_readonly_query(p_query, p_user_id), which trusted a caller-supplied
-- admin id and ran arbitrary SELECTs over the whole database.
--
-- 1. Anonymous callers get no function at all.
-- 2. Logged-in users keep what the app needs (RLS policies and the client call
--    many helpers as the 'authenticated' role).
-- 3. Server-only functions are limited to service_role (edge functions).

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;

-- Server-only: reached through edge functions that authenticate the caller first.
REVOKE EXECUTE ON FUNCTION public.execute_readonly_query(text, uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.get_pending_tickets_list() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.search_similar_resolved_tickets(uuid, text, integer) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.cleanup_old_email_logs() FROM authenticated;

-- Functions created from now on are not callable by anon/PUBLIC unless granted explicitly.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;
