import {
  corsHeaders,
  getServiceClient,
  hmacSha256Hex,
  jsonResponse,
  timingSafeEqualHex,
} from "../_shared/cors.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const webhookSecret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
  if (!webhookSecret) {
    return jsonResponse(
      { error: "RAZORPAY_WEBHOOK_SECRET is not configured." },
      503,
    );
  }

  const rawBody = await req.text();
  const receivedSig = req.headers.get("x-razorpay-signature") ?? "";
  const expectedSig = await hmacSha256Hex(webhookSecret, rawBody);
  const signatureValid = timingSafeEqualHex(receivedSig, expectedSig);

  const payload = JSON.parse(rawBody);
  const eventType = String(payload.event ?? "unknown");
  const entity = payload?.payload?.payment?.entity ?? {};
  const eventId = req.headers.get("x-razorpay-event-id") ??
    `${eventType}:${entity.id ?? Date.now()}`;

  const supabase = getServiceClient();

  // Record idempotently in payment_events
  const { data: existingEvent } = await supabase
    .from("payment_events")
    .select("id, processed")
    .eq("gateway_event_id", eventId)
    .maybeSingle();

  if (existingEvent) {
    return jsonResponse({ received: true, duplicate_webhook: true });
  }

  const { data: eventRow } = await supabase
    .from("payment_events")
    .insert({
      gateway_event_id: eventId,
      event_type: eventType,
      payload,
      signature_valid: signatureValid,
      processed: false,
    })
    .select("id")
    .single();

  if (!signatureValid) {
    return jsonResponse({ error: "Invalid webhook signature" }, 401);
  }

  try {
    if (eventType === "payment.captured" && entity.order_id && entity.id) {
      const { data: pending } = await supabase
        .from("payments")
        .select("id, bill_id, amount_paise, status")
        .eq("gateway_order_id", entity.order_id)
        .maybeSingle();

      if (pending && pending.status === "pending") {
        await supabase.from("payments").delete().eq("id", pending.id).eq(
          "status",
          "pending",
        );
        await supabase.rpc("record_payment_settlement", {
          p_bill_id: pending.bill_id,
          p_channel: "online",
          p_method: entity.method === "upi" ? "upi" : "razorpay",
          p_amount_paise: Number(entity.amount ?? pending.amount_paise),
          p_gateway_name: "razorpay",
          p_gateway_order_id: entity.order_id,
          p_gateway_payment_id: entity.id,
          p_signature_verified: true,
          p_cashier_id: null,
          p_idempotency_key: `rzp_pay_${entity.id}`,
          p_metadata: {
            verified_via: "webhook",
            method_detail: entity.method ?? "",
          },
        });
      }
    } else if (eventType === "payment.failed" && entity.order_id) {
      await supabase
        .from("payments")
        .update({
          status: "failed",
          metadata: {
            error_description: entity.error_description ??
              "Gateway payment failed",
          },
        })
        .eq("gateway_order_id", entity.order_id)
        .eq("status", "pending");
    }

    if (eventRow) {
      await supabase.from("payment_events").update({ processed: true }).eq(
        "id",
        eventRow.id,
      );
    }

    return jsonResponse({ received: true, processed: true });
  } catch (err) {
    if (eventRow) {
      await supabase
        .from("payment_events")
        .update({
          error_message: err instanceof Error
            ? err.message
            : "Processing failed",
        })
        .eq("id", eventRow.id);
    }
    return jsonResponse({ error: "Webhook processing error" }, 500);
  }
});
