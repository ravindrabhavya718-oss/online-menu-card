import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-guest-session, x-razorpay-signature",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function getServiceClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function hmacSha256Hex(
  secret: string,
  message: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signGuestSessionToken(
  sessionId: string,
  tableId: string,
): Promise<string> {
  const secret = Deno.env.get("QR_TOKEN_HMAC_SECRET");
  if (!secret) throw new Error("QR_TOKEN_HMAC_SECRET is not configured");
  const exp = Date.now() + 12 * 60 * 60 * 1000; // 12h max dine-in window
  const payload = `${sessionId}.${tableId}.${exp}`;
  const sig = await hmacSha256Hex(secret, payload);
  return `${payload}.${sig}`;
}

export async function verifyGuestSessionToken(
  token: string | null,
): Promise<{ sessionId: string; tableId: string } | null> {
  if (!token) return null;
  const secret = Deno.env.get("QR_TOKEN_HMAC_SECRET");
  if (!secret) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [sessionId, tableId, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return null;
  const expectedSig = await hmacSha256Hex(
    secret,
    `${sessionId}.${tableId}.${expStr}`,
  );
  if (!timingSafeEqualHex(sig, expectedSig)) return null;
  return { sessionId, tableId };
}

export async function getAuthenticatedStaff(req: Request) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const jwt = authHeader.slice(7);
  const supabase = getServiceClient();
  const { data: userRes, error } = await supabase.auth.getUser(jwt);
  if (error || !userRes.user) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "id, full_name, role_code, is_active, account_status, assigned_station_id",
    )
    .eq("id", userRes.user.id)
    .single();
  if (
    !profile || !profile.is_active || profile.account_status !== "active"
  ) return null;
  return profile;
}
