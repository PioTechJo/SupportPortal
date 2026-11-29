-- SECURITY: public.customers (every bank the company serves) was readable by
-- the anonymous role ("Allow anonymous read", using true) and by EVERY signed-in
-- user ("customers_read_authenticated", using true), so any bank user — and any
-- stranger holding the public anon key — could list all banks.
--
-- Keep only the "Customers read" policy: internal staff see every customer, a
-- bank user sees only their own.
--
-- ORDER MATTERS: apply this only AFTER the frontend that reads customers with
-- the signed-in client (commit "Read customers with the signed-in client ...")
-- is live, otherwise lookups made without a session return nothing.

DROP POLICY IF EXISTS "Allow anonymous read" ON public.customers;
DROP POLICY IF EXISTS "customers_read_authenticated" ON public.customers;
