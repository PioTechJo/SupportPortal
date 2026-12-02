-- Any Pio-Tech staff member can now be assigned a ticket (Assign dropdown lists all
-- non-bank staff). Whoever is the assignee must be able to read that ticket,
-- whatever their role (e.g. TEAM_MEMBER previously saw only escalated tickets).
-- Bank roles are never assignable, and this only exposes tickets assigned to the caller.
DROP POLICY IF EXISTS "Tickets read assignee" ON public.tickets;
CREATE POLICY "Tickets read assignee" ON public.tickets
  FOR SELECT TO authenticated
  USING (assigned_to = auth.uid());
