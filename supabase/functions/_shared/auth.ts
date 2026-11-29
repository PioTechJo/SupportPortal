// Caller authentication/authorization for Edge Functions.
//
// IMPORTANT: `verify_jwt = true` alone is NOT enough. The public anon key is a
// valid JWT, so it passes that check. A function that does anything sensitive
// must resolve the real signed-in user and check their role, as done here.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

// Roles that administer the portal (same list the frontend treats as admin).
export const ADMIN_ROLES = ["ADMIN", "ADMINISTRATOR", "SYS_ADMIN", "CEO", "SUPPORT_MANAGER"];
export const BANK_ROLES = ["BANK_USER", "BANK_MANAGER", "BANK_ADMIN"];

export interface Caller {
  id: string;
  email: string | null;
  roleCode: string;
  customerId: string | null;
  isAdmin: boolean;
  isBank: boolean;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase environment configuration is missing.");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

// Resolves the signed-in user from the Authorization header. Throws 401 when
// there is no real user (missing token, anon key, expired token) and 403 when
// `roles` is given and the user's role is not one of them.
export async function requireCaller(req: Request, roles?: string[]): Promise<Caller> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new HttpError(401, "Authentication required.");

  const admin = adminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, "Authentication required.");

  const { data: profile } = await admin
    .from("users")
    .select("email, customer_id, roles!users_role_id_fkey(role_code)")
    .eq("id", data.user.id)
    .maybeSingle();

  const roleRow: any = Array.isArray((profile as any)?.roles) ? (profile as any).roles[0] : (profile as any)?.roles;
  const roleCode = String(roleRow?.role_code ?? "").toUpperCase();
  if (!roleCode) throw new HttpError(403, "Your account has no role.");

  if (roles && !roles.map((r) => r.toUpperCase()).includes(roleCode)) {
    throw new HttpError(403, "You are not allowed to do this.");
  }

  return {
    id: data.user.id,
    email: (profile as any)?.email ?? data.user.email ?? null,
    roleCode,
    customerId: (profile as any)?.customer_id ?? null,
    isAdmin: ADMIN_ROLES.includes(roleCode),
    isBank: BANK_ROLES.includes(roleCode),
  };
}

// For scheduled jobs (pg_cron) that have no user: a shared secret header
// (x-cron-secret). The secret lives only inside the database
// (private.app_secrets) and is checked by verify_cron_secret(), which only the
// service role can call.
export async function hasValidCronSecret(req: Request): Promise<boolean> {
  const given = req.headers.get("x-cron-secret");
  if (!given) return false;
  const { data, error } = await adminClient().rpc("verify_cron_secret", { p_secret: given });
  return !error && data === true;
}

export function errorResponse(err: unknown, corsHeaders: Record<string, string>): Response {
  const status = err instanceof HttpError ? err.status : 500;
  const message = err instanceof Error ? err.message : "Unexpected error";
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
