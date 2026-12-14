import {
  corsHeaders,
  getAuthenticatedStaff,
  getServiceClient,
  jsonResponse,
  sha256Hex,
  signGuestSessionToken,
} from "../_shared/cors.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const body = await req.json();
    const supabase = getServiceClient();

    // Staff action: generate or rotate non-guessable QR token for a table
    if (body.action === "rotate_qr") {
      const staff = await getAuthenticatedStaff(req);
      if (!staff || !["owner", "manager"].includes(staff.role_code)) {
        return jsonResponse({ error: "Unauthorized" }, 403);
      }
      const tableId = String(body.table_id ?? "");
      if (!tableId) return jsonResponse({ error: "table_id is required" }, 400);

      // Revoke existing active tokens for this table
      await supabase
        .from("qr_tokens")
        .update({ is_active: false, revoked_at: new Date().toISOString() })
        .eq("table_id", tableId)
        .eq("is_active", true);

      // Generate 24-byte random URL-safe token (never exposes table DB ID)
      const bytes = crypto.getRandomValues(new Uint8Array(24));
      const rawToken = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
        .join("");
      const tokenHash = await sha256Hex(rawToken);

      const { data: inserted, error: insErr } = await supabase
        .from("qr_tokens")
        .insert({
          table_id: tableId,
          token_hash: tokenHash,
          token_preview: `${rawToken.slice(0, 6)}...${rawToken.slice(-4)}`,
          is_active: true,
          created_by: staff.id,
        })
        .select("id, token_preview, created_at")
        .single();

      if (insErr) return jsonResponse({ error: insErr.message }, 400);

      await supabase.from("audit_logs").insert({
        actor_id: staff.id,
        actor_role: staff.role_code,
        action: "qr_token.rotated",
        entity_type: "dining_tables",
        entity_id: tableId,
        after_state: {
          qr_token_id: inserted.id,
          token_preview: inserted.token_preview,
        },
      });

      return jsonResponse({ raw_token: rawToken, token_record: inserted });
    }

    // Guest QR scan validation
    const qrToken = String(body.qr_token ?? "").trim();
    if (!qrToken || qrToken.length < 16) {
      return jsonResponse({ error: "Invalid or missing table QR token." }, 400);
    }

    const tokenHash = await sha256Hex(qrToken);
    const { data: tokenRow, error: tokenErr } = await supabase
      .from("qr_tokens")
      .select(
        "id, table_id, is_active, expires_at, dining_tables(id, table_code, display_name, section, capacity, is_active)",
      )
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (tokenErr) {
      return jsonResponse({
        error:
          "Unable to verify this table QR code right now. Please try again.",
      }, 500);
    }

    if (!tokenRow) {
      return jsonResponse({
        error: "This table QR code is invalid. Scan an active table QR code.",
      }, 404);
    }

    if (!tokenRow.is_active) {
      return jsonResponse({
        error:
          "This table QR code has been deactivated. Please ask staff for a current QR code.",
      }, 410);
    }

    if (tokenRow.expires_at && new Date(tokenRow.expires_at) <= new Date()) {
      return jsonResponse({
        error:
          "This table QR code has expired. Please ask staff for a current QR code.",
      }, 410);
    }

    const table = Array.isArray(tokenRow.dining_tables)
      ? tokenRow.dining_tables[0]
      : tokenRow.dining_tables;

    if (!table || !table.is_active) {
      return jsonResponse(
        {
          error:
            "This dining table is inactive. Please ask staff to assign you another table.",
        },
        410,
      );
    }

    // Reuse existing open session or open a new session
    let { data: session } = await supabase
      .from("table_sessions")
      .select(
        "id, table_id, status, preferred_language, guest_count, opened_at",
      )
      .eq("table_id", table.id)
      .in("status", ["open", "bill_requested", "settled"])
      .maybeSingle();

    if (!session) {
      const sessionSecretBytes = crypto.getRandomValues(new Uint8Array(24));
      const sessionSecretHash = await sha256Hex(
        Array.from(sessionSecretBytes, (b) => b.toString(16).padStart(2, "0"))
          .join(""),
      );
      const prefLang = ["en", "te", "hi"].includes(body.preferred_language)
        ? body.preferred_language
        : "en";

      const { data: created, error: createErr } = await supabase
        .from("table_sessions")
        .insert({
          table_id: table.id,
          session_token_hash: sessionSecretHash,
          status: "open",
          opened_by_qr_token_id: tokenRow.id,
          preferred_language: prefLang,
        })
        .select(
          "id, table_id, status, preferred_language, guest_count, opened_at",
        )
        .single();

      if (createErr) return jsonResponse({ error: createErr.message }, 500);
      session = created;

      await supabase
        .from("dining_tables")
        .update({ occupancy_status: "occupied" })
        .eq("id", table.id);
    }

    const signedSessionToken = await signGuestSessionToken(
      session.id,
      table.id,
    );

    const { data: settings } = await supabase
      .from("restaurant_settings")
      .select(
        "brand_name, is_placeholder_brand, tagline, currency_code, currency_symbol, supported_languages, default_language, logo_url, razorpay_enabled, ai_enabled",
      )
      .single();

    return jsonResponse({
      guest_session_token: signedSessionToken,
      session,
      table: {
        table_code: table.table_code,
        display_name: table.display_name,
        section: table.section,
      },
      restaurant: settings,
    });
  } catch (err) {
    return jsonResponse({
      error: err instanceof Error ? err.message : "Unexpected server error",
    }, 500);
  }
});
