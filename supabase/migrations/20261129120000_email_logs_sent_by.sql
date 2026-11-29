-- Record WHO triggered each email, so send-email can rate-limit per caller and
-- so abuse can be traced. Existing rows stay NULL.

ALTER TABLE public.email_logs
  ADD COLUMN IF NOT EXISTS sent_by uuid;

CREATE INDEX IF NOT EXISTS email_logs_sent_by_sent_at_idx
  ON public.email_logs (sent_by, sent_at DESC);
