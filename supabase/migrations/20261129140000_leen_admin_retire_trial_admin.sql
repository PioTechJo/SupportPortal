-- Admin hand-over (done on 2026-11-29):
--   * leen.aloraidi@pio-tech.com becomes the portal ADMIN (and belongs to the
--     internal Pio-Tech customer instead of a bank).
--   * admin@pio-tech.com was only used during the trial period: it can no longer
--     sign in and is hidden/inactive, but the account row is KEPT because it
--     owns ticket and audit history (deleting it would break those records).
--   * "All Admins" notifications only go to ACTIVE admins.
-- Written as no-ops when the accounts do not exist (e.g. on a fresh database).

-- 1. Leen becomes the admin
UPDATE public.users
SET role_id = (SELECT id FROM public.roles WHERE role_code = 'ADMIN'),
    customer_id = (SELECT id FROM public.customers WHERE customer_name = 'Pio-Tech Internal' LIMIT 1),
    active = true,
    is_active = true
WHERE lower(email) = 'leen.aloraidi@pio-tech.com';

UPDATE auth.users
SET raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('role', 'ADMIN')
WHERE lower(email) = 'leen.aloraidi@pio-tech.com';

-- 2. Retire the trial admin: no login, inactive, sessions revoked, history kept
UPDATE public.users
SET active = false, is_active = false
WHERE lower(email) = 'admin@pio-tech.com';

UPDATE auth.users
SET banned_until = now() + interval '100 years'
WHERE lower(email) = 'admin@pio-tech.com';

DELETE FROM auth.refresh_tokens
WHERE user_id::text IN (SELECT id::text FROM auth.users WHERE lower(email) = 'admin@pio-tech.com');

DELETE FROM auth.sessions
WHERE user_id IN (SELECT id FROM auth.users WHERE lower(email) = 'admin@pio-tech.com');

-- 3. Notifications to "all admins" skip inactive admins
CREATE OR REPLACE FUNCTION public.get_admin_user_ids()
RETURNS TABLE(id uuid)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT u.id
  FROM users u
  JOIN roles r ON u.role_id = r.id
  WHERE r.role_code = 'ADMIN'
    AND COALESCE(u.active, true)
    AND COALESCE(u.is_active, true);
$$;
