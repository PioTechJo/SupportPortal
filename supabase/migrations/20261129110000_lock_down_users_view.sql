-- SECURITY: public.vw_users_full is a SECURITY DEFINER view (it bypasses RLS)
-- and was readable by the anonymous role, so anyone with the public anon key
-- could list every user's name, email, role and bank. Nothing in the app uses
-- it. Remove all client access and make it respect RLS if it is ever re-exposed.

REVOKE ALL ON public.vw_users_full FROM PUBLIC, anon, authenticated;
ALTER VIEW public.vw_users_full SET (security_invoker = true);
