import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const authHeader = req.headers.get("Authorization");
    if (!url || !anonKey || !serviceKey || !authHeader) throw new Error("Server authentication is not configured.");
    const callerClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !callerData.user) return new Response(JSON.stringify({ error: "Sign in again to continue." }), { status: 401, headers: { ...cors, "Content-Type": "application/json" } });
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: roleData, error: roleError } = await admin.from("user_roles").select("role").eq("user_id", callerData.user.id).maybeSingle();
    if (roleError || roleData?.role !== "super_admin") return new Response(JSON.stringify({ error: "Only Super Admin can create kitchen staff accounts." }), { status: 403, headers: { ...cors, "Content-Type": "application/json" } });
    const body = await req.json();
    const fullName = String(body.full_name || "").trim();
    const username = String(body.username || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (fullName.length < 2 || fullName.length > 80) throw new Error("Enter a name between 2 and 80 characters.");
    if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(username)) throw new Error("Username must be 3–24 characters and use letters, numbers, dots, underscores or hyphens.");
    if (password.length < 10) throw new Error("Password must be at least 10 characters.");
    const email = `kitchen.${username}@staff.golden-calabash.invalid`;
    const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName, staff_username: username, account_type: "kitchen_staff" } });
    if (createError || !created.user) throw new Error(createError?.message || "Could not create staff account.");
    const { error: roleUpdateError } = await admin.from("user_roles").upsert(
      { user_id: created.user.id, role: "kitchen_staff" },
      { onConflict: "user_id" }
    );
    if (roleUpdateError) {
      await admin.auth.admin.deleteUser(created.user.id);
      throw new Error("Account setup failed. No staff account was kept. " + roleUpdateError.message);
    }
    return new Response(JSON.stringify({ success: true, username, full_name: fullName }), { status: 200, headers: { ...cors, "Content-Type": "application/json" } });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Unexpected server error." }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
  }
});