import {
  corsHeaders,
  getServiceClient,
  jsonResponse,
  verifyGuestSessionToken,
} from "../_shared/cors.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const guestToken = req.headers.get("x-guest-session");
    const verified = await verifyGuestSessionToken(guestToken);
    if (!verified) {
      return jsonResponse(
        { error: "Unauthorized or expired table session." },
        401,
      );
    }

    const body = await req.json();
    const action = String(body.action ?? "get_state");
    const supabase = getServiceClient();

    const { data: session } = await supabase
      .from("table_sessions")
      .select(
        "id, table_id, status, preferred_language, opened_at, bill_requested_at",
      )
      .eq("id", verified.sessionId)
      .eq("table_id", verified.tableId)
      .single();

    if (!session || ["closed", "void"].includes(session.status)) {
      return jsonResponse({ error: "Table session is closed." }, 403);
    }

    if (action === "set_language") {
      const lang = String(body.language ?? "en");
      if (!["en", "te", "hi"].includes(lang)) {
        return jsonResponse({ error: "Unsupported language" }, 400);
      }
      await supabase
        .from("table_sessions")
        .update({ preferred_language: lang })
        .eq("id", session.id);
      return jsonResponse({ preferred_language: lang });
    }

    if (action === "request_bill") {
      await supabase
        .from("table_sessions")
        .update({
          status: session.status === "settled" ? "settled" : "bill_requested",
          bill_requested_at: session.bill_requested_at ??
            new Date().toISOString(),
        })
        .eq("id", session.id);

      await supabase
        .from("dining_tables")
        .update({ occupancy_status: "bill_requested" })
        .eq("id", session.table_id);

      return jsonResponse({ status: "bill_requested" });
    }

    // Default: get_state — returns orders, order_items, consolidated bill, and payments for ONLY this session
    const { data: orders } = await supabase
      .from("orders")
      .select(
        "id, order_number, status, special_instructions, subtotal_paise, created_at, order_items(id, item_name_snapshot, item_name_localized_snapshot, unit_price_paise_snapshot, addons_snapshot, addons_total_paise, quantity, line_total_paise, special_instructions, kitchen_status)",
      )
      .eq("table_session_id", session.id)
      .order("created_at", { ascending: false });

    const { data: bill } = await supabase
      .from("bills")
      .select(
        "id, invoice_number, status, restaurant_snapshot, subtotal_paise, discount_paise, loyalty_discount_paise, loyalty_reward_label, loyalty_reward_order_item_id, taxable_paise, loyalty_reward_id, tax_rate_bps, tax_amount_paise, tax_breakdown, service_charge_paise, grand_total_paise, amount_paid_paise, outstanding_paise, finalized_at, bill_items(id, item_name_snapshot, quantity, unit_price_paise, addons_total_paise, line_total_paise), payments(id, channel, method, amount_paise, status, gateway_payment_id, captured_at)",
      )
      .eq("table_session_id", session.id)
      .neq("status", "cancelled")
      .maybeSingle();

    return jsonResponse({
      session,
      orders: orders ?? [],
      bill: bill ?? null,
    });
  } catch (err) {
    return jsonResponse({
      error: err instanceof Error ? err.message : "Server error",
    }, 500);
  }
});
