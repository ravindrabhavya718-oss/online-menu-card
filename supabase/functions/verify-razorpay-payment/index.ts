import {
  corsHeaders,
  getAuthenticatedStaff,
  getServiceClient,
  hmacSha256Hex,
  jsonResponse,
  timingSafeEqualHex,
  verifyGuestSessionToken,
} from "../_shared/cors.ts";
import {
  isGuestSessionBoundToBill,
  isPaymentStaffRole,
} from "../_shared/payment-authorization.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const guestVerified = await verifyGuestSessionToken(
      req.headers.get("x-guest-session"),
    );
    const staff = guestVerified ? null : await getAuthenticatedStaff(req);
    if (!guestVerified && !staff) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
    if (staff && !isPaymentStaffRole(staff.role_code)) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }

    const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
    if (!keySecret) {
      return jsonResponse({
        configured: false,
        error: "RAZORPAY_KEY_SECRET is not configured.",
      }, 503);
    }

    const body = await req.json();
    const razorpayOrderId = String(body.razorpay_order_id ?? "");
    const razorpayPaymentId = String(body.razorpay_payment_id ?? "");
    const razorpaySignature = String(body.razorpay_signature ?? "");
    const billId = String(body.bill_id ?? "");

    if (
      !razorpayOrderId || !razorpayPaymentId || !razorpaySignature || !billId
    ) {
      return jsonResponse({
        error: "Missing required Razorpay verification fields.",
      }, 400);
    }

    const expectedSignature = await hmacSha256Hex(
      keySecret,
      `${razorpayOrderId}|${razorpayPaymentId}`,
    );
    if (!timingSafeEqualHex(expectedSignature, razorpaySignature)) {
      return jsonResponse({
        error: "Invalid payment signature. Payment not confirmed.",
      }, 400);
    }

    const supabase = getServiceClient();
    const { data: pendingPayment } = await supabase
      .from("payments")
      .select("id, bill_id, table_session_id, amount_paise, status")
      .eq("gateway_order_id", razorpayOrderId)
      .eq("bill_id", billId)
      .single();

    if (!pendingPayment) {
      return jsonResponse(
        { error: "Matching gateway order record not found." },
        404,
      );
    }
    if (
      guestVerified &&
      !isGuestSessionBoundToBill(
        guestVerified.sessionId,
        pendingPayment.table_session_id,
      )
    ) {
      return jsonResponse({ error: "Forbidden for this table session" }, 403);
    }

    if (pendingPayment.status === "captured") {
      return jsonResponse({
        verified: true,
        idempotent_replay: true,
        payment_id: pendingPayment.id,
      });
    }

    // Remove pending placeholder and settle atomically via RPC (or update in lock)
    await supabase.from("payments").delete().eq("id", pendingPayment.id).eq(
      "status",
      "pending",
    );

    const { data: settled, error: settleErr } = await supabase.rpc(
      "record_payment_settlement",
      {
        p_bill_id: billId,
        p_channel: "online",
        p_method: "razorpay",
        p_amount_paise: pendingPayment.amount_paise,
        p_gateway_name: "razorpay",
        p_gateway_order_id: razorpayOrderId,
        p_gateway_payment_id: razorpayPaymentId,
        p_signature_verified: true,
        p_cashier_id: staff?.id ?? null,
        p_idempotency_key: `rzp_pay_${razorpayPaymentId}`,
        p_metadata: { verified_via: "checkout_signature" },
      },
    );

    if (settleErr) return jsonResponse({ error: settleErr.message }, 400);

    return jsonResponse({ verified: true, settlement: settled });
  } catch (err) {
    return jsonResponse({
      error: err instanceof Error ? err.message : "Verification error",
    }, 500);
  }
});
