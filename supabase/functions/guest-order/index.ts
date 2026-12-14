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
    const idempotencyKey = String(body.idempotency_key ?? "").trim();
    const specialInstructions = String(body.special_instructions ?? "").slice(
      0,
      400,
    );
    const items = Array.isArray(body.items) ? body.items : [];

    if (!idempotencyKey || idempotencyKey.length < 8) {
      return jsonResponse({ error: "Valid idempotency_key is required." }, 400);
    }
    if (items.length === 0 || items.length > 50) {
      return jsonResponse({
        error: "Order must contain between 1 and 50 line items.",
      }, 400);
    }

    const sanitizedItems = items.map((item: Record<string, unknown>) => ({
      menu_item_id: String(item.menu_item_id ?? ""),
      quantity: Number(item.quantity ?? 0),
      addon_ids: Array.isArray(item.addon_ids)
        ? item.addon_ids.map(String)
        : [],
      special_instructions: String(item.special_instructions ?? "").slice(
        0,
        200,
      ),
    }));

    const supabase = getServiceClient();
    const { data, error } = await supabase.rpc("create_dinein_order", {
      p_table_session_id: verified.sessionId,
      p_idempotency_key: idempotencyKey,
      p_source: "customer_qr",
      p_placed_by_staff_id: null,
      p_special_instructions: specialInstructions,
      p_items: sanitizedItems,
    });

    if (error) return jsonResponse({ error: error.message }, 400);
    return jsonResponse(data, 201);
  } catch (err) {
    return jsonResponse({
      error: err instanceof Error ? err.message : "Order creation failed",
    }, 500);
  }
});
