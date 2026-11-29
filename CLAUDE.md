# Pio-Tech Support Portal

Ticketing portal for Pio-Tech's banking customers: banks open tickets, the Pio-Tech
support team assigns, resolves and reports on them. React 19 + Vite + TypeScript +
Tailwind 4 + TanStack Query + i18next (English/Arabic, RTL), served by a small Express
server (`server.ts`). Backend is Supabase (Postgres + RLS + Edge Functions); mail goes
through Microsoft Graph.

## Commands
- `npm run dev` — dev server (tsx server.ts, port 3000)
- `npm run lint` — this is `tsc --noEmit`; run it after TypeScript edits
- `npm run build` — vite build + bundles `server.ts` into `dist/`
- There is no CI and almost no tests (`tests/` has two Playwright stubs).

## Supabase
- The app's project is **Support** (`ybacrvdkbgljdykdogpz`, ap-southeast-2). The account has other
  projects (Fraud, BI_Com, ...) — never run SQL or deploy there for this app.
- Schema changes are **migrations**: add `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql` AND apply
  the same SQL to the live project. Never edit a migration that already exists; write a new one.
- Edge functions live in `supabase/functions/<name>/index.ts` (shared mail helper:
  `_shared/graph-mail.ts`). Deploy changes to the live project too, not just the repo.
- Roles: ADMIN/SYS_ADMIN/SUPPORT_MANAGER/CEO (admin-type), SUPPORT_ENGINEER, TEAM_LEAD/TEAM_MEMBER,
  BANK_USER/BANK_MANAGER/BANK_ADMIN (the bank). The admin user belongs to the "Pio-Tech Internal"
  customer, so `users.customer_id` does NOT mean "is a bank user" — check the role.
- Most of the repo root (`temp_*.sql`, `get_*.cjs`, `test_*.cjs`, `batch_*.sql`, `supabase/check_*.json`)
  is old scratch/debug output, not source of truth. `.claude/settings.local.json` contains secrets — never
  copy or print them.

## Security rules (banks use this system — do not weaken)
- **The anon key is public** (it ships in the frontend). Anything reachable with it must be safe for a stranger.
- **Edge functions must authenticate the caller in code.** `verify_jwt = true` is NOT enough: the anon key is a valid
  JWT. Use `requireCaller(req, ROLES)` from `supabase/functions/_shared/auth.ts` (resolves the real user + role).
  Never trust a user id / email / role sent in the request body. Scheduled functions (pg_cron) use the
  `x-cron-secret` header (`hasValidCronSecret`); the secret lives only in `private.app_secrets`.
- **DB functions:** anon has no EXECUTE on anything. New functions are not callable by anon by default (default
  privileges revoked). A function that must be server-only is granted to `service_role` only. Never create a
  SECURITY DEFINER function/view that returns data without checking `auth.uid()` / role inside.
- `send-email` rate-limits non-admin callers and restricts recipients (internal domain, configured mailboxes, known
  users; bank users only their own bank). Keep new mail features behind the same checks.
- Never put API keys in `.claude/settings.local.json` rules or in `curl` commands; use environment variables.

## Conventions
- Every user-facing string needs a key in BOTH `src/i18n/locales/en.json` and `ar.json`.
- Dates shown to users are in the user's local time; business logic that depends on the weekday uses
  `Asia/Amman`.
- API access is centralised in `src/lib/api.ts` and the Supabase client in `src/lib/supabase.ts`.
- Mark `TicketDetail.tsx` (3k lines), `api.ts` and `Tickets.tsx` as large: read the relevant section, don't load whole files.

## Business rules (easy to break)
- **Ticket types:** `SUPPORT` and `DEVELOPMENT`. Development tickets have **no priority**; their due date is
  the timeline the bank requested; the number gets a `DV - ` prefix. Assign/emails work the same as Support.
- **Ticket number:** `<serial> - <project code>` (project code added by an insert trigger from the bank's
  maintenance contract). Email subjects are `<ticket no> - <title>`.
- **SLA:** days from SLA Configuration (`system_settings.sla_days_<priority>`) are **working days** — Friday and
  Saturday never count; the creation day counts as day 1. Implemented once in the DB (`add_business_days`) and
  recomputed by trigger when priority or created date changes (not for Development). Manual overrides are
  admin-or-assignee only; admins need no reason (stored as "Changed by admin").
- **Overdue** starts the day *after* the due date (`src/lib/sla.ts`).
- **Statuses:** NEW → INVESTIGATION ("Support Action") / DEVELOPMENT_ACTION → RESOLVED_PENDING_APPROVAL →
  CLOSED → APPROVED (bank). Transitions are enforced by the `enforce_ticket_workflow` trigger. Closing: an
  admin, or the assignee if the ticket was never escalated to another team.

## Email notifications
Templates live in `email_templates` (editable on the Email Templates admin page: subject, body, To roles,
CC roles). Code path: `getEmailDispatch` → `sendDispatchEmail` in `src/lib/emailTemplates.ts` → `send-email`
function (one message, multiple To/CC). Current routing:
- **New ticket:** one email to `support@` and `support.team@` only.
- **First assignment:** email to the bank (To: bank users picked in the wizard's Notify step + the assignee;
  CC `support@`) and a separate email to the assignee (CC `support.team@`).
- **Reassignment:** internal only — new assignee + CC `support.team@`; the bank is NOT emailed again.
- Emails are sent in the background; a failed send only shows in Email Logs / console.
- Bank-facing roles: only users with a BANK_* role count as "the bank" (an admin who created the ticket does not).

## Hooks (`.claude/settings.json`, scripts in `.claude/hooks/`)
- **protect-files** (PreToolUse Edit/Write): blocks `.env*`, `package-lock.json`, and migrations already
  committed to git — add a NEW migration instead of editing one. Uncommitted migrations stay editable.
- **i18n-parity** (PostToolUse): after editing `en.json`/`ar.json`, fails if the two files' keys differ.
- **stop-typecheck** (Stop): runs `tsc --noEmit` when `src/**/*.ts(x)` changed; errors must be fixed before finishing.
  It retries only once per stop (loop guard).

## Working with me
- Reply in Arabic (Jordanian dialect), keeping technical terms in English.
- Commit/push only when asked; stage specific files — leave `Features.docx`, the self-service `.docx`,
  `Reports/` and `supabase/.temp/` out of commits.
- Say clearly what was *not* verified (e.g. UI checked only by typecheck, not in a browser).
