import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { sendEmail } from "../_shared/graph-mail.ts";
import { adminClient, requireCaller, HttpError, errorResponse } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
const INTERNAL_DOMAIN = "@pio-tech.com";
const MAX_RECIPIENTS = 20;
const MAX_SUBJECT = 300;
const MAX_BODY = 20000;
// Non-admin callers: at most this many recipient-emails per sliding window.
const RATE_LIMIT = 60;
const RATE_WINDOW_MINUTES = 10;

// Addresses the portal itself is configured to notify (support mailboxes,
// management escalation, report recipients). Any signed-in user's action may
// notify these, e.g. a bank user opening a ticket notifies the support team.
const TRUSTED_SETTING_KEYS = [
  "support_group_email",
  "support_email",
  "support_team_email",
  "management_escalation_recipients",
  "daily_report_all_recipients",
  "daily_report_support_recipients",
];

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // `verify_jwt` alone accepts the public anon key; resolve the real user.
    const caller = await requireCaller(req);

    // `to` is one address or a list; `cc` is an optional list. All recipients
    // share ONE message (one To line, one CC line).
    const { to, cc, subject, body, ticket_id } = await req.json();

    const toList: string[] = (Array.isArray(to) ? to : [to])
      .map((e: any) => String(e ?? "").trim())
      .filter(Boolean);
    const ccList: string[] = (Array.isArray(cc) ? cc : [])
      .map((e: any) => String(e ?? "").trim())
      .filter(Boolean);

    if (toList.length === 0 || !subject || !body) {
      throw new HttpError(400, "Missing required parameters: to, subject, body");
    }
    if (String(subject).length > MAX_SUBJECT || String(body).length > MAX_BODY) {
      throw new HttpError(400, "Subject or body is too long.");
    }
    const all = [...new Set([...toList, ...ccList].map((e) => e.toLowerCase()))];
    if (all.length > MAX_RECIPIENTS) {
      throw new HttpError(400, `At most ${MAX_RECIPIENTS} recipients are allowed.`);
    }
    const invalid = [...toList, ...ccList].filter((e) => !EMAIL_RE.test(e));
    if (invalid.length > 0) {
      throw new HttpError(400, `Invalid email address: ${invalid.join(", ")}`);
    }

    const admin = adminClient();

    if (!caller.isAdmin) {
      // 1. Rate limit per caller.
      const since = new Date(Date.now() - RATE_WINDOW_MINUTES * 60 * 1000).toISOString();
      const { count } = await admin
        .from("email_logs")
        .select("id", { count: "exact", head: true })
        .eq("sent_by", caller.id)
        .gte("sent_at", since);
      if ((count ?? 0) + all.length > RATE_LIMIT) {
        throw new HttpError(429, "Too many emails sent recently. Please try again in a few minutes.");
      }

      // 2. Recipients must be known: internal staff, addresses the portal is
      //    configured to notify, or existing portal users — and a bank user may
      //    only reach internal staff, configured addresses and users of their
      //    OWN bank.
      const trusted = new Set<string>();
      const { data: settings } = await admin
        .from("system_settings")
        .select("setting_value")
        .in("setting_key", TRUSTED_SETTING_KEYS);
      (settings || []).forEach((s: any) =>
        String(s.setting_value || "")
          .split(",")
          .map((e: string) => e.trim().toLowerCase())
          .filter(Boolean)
          .forEach((e: string) => trusted.add(e))
      );

      const unknown: string[] = [];
      for (const address of all) {
        if (address.endsWith(INTERNAL_DOMAIN) || trusted.has(address)) continue;
        const { data: u } = await admin
          .from("users")
          .select("customer_id")
          .ilike("email", address)
          .maybeSingle();
        const allowed = !!u && (!caller.isBank || u.customer_id === caller.customerId);
        if (!allowed) unknown.push(address);
      }
      if (unknown.length > 0) {
        throw new HttpError(403, `You are not allowed to email: ${unknown.join(", ")}`);
      }
    }

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #f8fafc; padding: 20px; text-align: center; border-bottom: 3px solid #3b82f6;">
          <h2 style="color: #1e293b; margin: 0;">Pio-Tech Support Portal</h2>
        </div>
        <div style="padding: 24px; line-height: 1.6; font-size: 15px;">
          ${String(body).replace(/\n/g, '<br>')}
        </div>
        <div style="background-color: #f1f5f9; padding: 15px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0;">
          This is an automated notification from the Pio-Tech Support Portal.<br>
          Please do not reply directly to this email.
        </div>
      </div>
    `;

    let emailStatus = 'sent';
    let errorMessage = null;

    try {
      await sendEmail({ to: toList, cc: ccList, subject, html: htmlBody });
    } catch (err: any) {
      emailStatus = 'failed';
      errorMessage = err.message;
    }

    // Log one row per recipient (To and CC), including who triggered it.
    try {
      const toSet = new Set(toList.map((a) => a.toLowerCase()));
      const rows = [
        ...toList,
        ...ccList.filter((a) => !toSet.has(a.toLowerCase())),
      ].map((email) => ({
        recipient_email: email,
        subject: subject,
        status: emailStatus,
        error_message: errorMessage,
        related_ticket_id: ticket_id || null,
        sent_by: caller.id,
      }));
      await admin.from('email_logs').insert(rows);
    } catch (logErr) {
      console.error("Failed to log email to database:", logErr);
    }

    if (emailStatus === 'failed') {
      return new Response(JSON.stringify({ error: errorMessage }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true, message: "Email sent successfully" }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    if (err instanceof HttpError) return errorResponse(err, corsHeaders);
    console.error("Email sending error:", err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
