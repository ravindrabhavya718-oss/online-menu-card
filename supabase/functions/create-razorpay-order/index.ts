import {
  corsHeaders,
  getAuthenticatedStaff,
  getServiceClient,
  jsonResponse,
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

    const keyId = Deno.env.get("RAZORPAY_KEY_ID");
    const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
    if (!keyId || !keySecret) {
      return jsonResponse(
        {
          configured: false,
          status: "awaiting_credentials",
          error:
            "Razorpay API credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on the server.",
        },
        503,
      );
    }

    const body = await req.json();
    const billId = String(body.bill_id ?? "");
    if (!billId) return jsonResponse({ error: "bill_id is required" }, 400);

    const supabase = getServiceClient();
    const { data: bill, error: billErr } = await supabase
      .from("bills")
      .select(
        "id, invoice_number, table_session_id, outstanding_paise, status, restaurant_snapshot",
      )
      .eq("id", billId)
      .single();

    if (billErr || !bill) return jsonResponse({ error: "Bill not found" }, 404);
    if (
      guestVerified &&
      !isGuestSessionBoundToBill(guestVerified.sessionId, bill.table_session_id)
    ) {
      return jsonResponse({ error: "Forbidden for this table session" }, 403);
    }
    if (
      bill.outstanding_paise <= 0 ||
      ["paid", "cancelled", "credit_note_issued"].includes(bill.status)
    ) {
      return jsonResponse(
        { error: "Bill has no outstanding payable balance." },
        400,
      );
    }

    const requestedAmount = body.amount_paise
      ? Number(body.amount_paise)
      : bill.outstanding_paise;
    if (
      !Number.isInteger(requestedAmount) || requestedAmount <= 0 ||
      requestedAmount > bill.outstanding_paise
    ) {
      return jsonResponse({ error: "Invalid payment amount in paise." }, 400);
    }

    const currency =
      (bill.restaurant_snapshot as Record<string, string>)?.currency_code ??
        "INR";
    const basicAuth = btoa(`${keyId}:${keySecret}`);

    const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: requestedAmount,
        currency,
        receipt: bill.invoice_number,
        notes: {
          bill_id: bill.id,
          table_session_id: bill.table_session_id,
        },
      }),
    });

    const rzpData = await rzpRes.json();
    if (!rzpRes.ok) {
      return jsonResponse({
        error: rzpData?.error?.description ?? "Razorpay order creation failed",
      }, 502);
    }

    const idempotencyKey = `rzp_ord_${rzpData.id}`;
    await supabase.from("payments").insert({
      bill_id: bill.id,
      table_session_id: bill.table_session_id,
      channel: "online",
      method: "razorpay",
      amount_paise: requestedAmount,
      status: "pending",
      gateway_name: "razorpay",
      gateway_order_id: rzpData.id,
      gateway_signature_verified: false,
      idempotency_key: idempotencyKey,
    });

    return jsonResponse({
      configured: true,
      razorpay_key_id: keyId,
      gateway_order_id: rzpData.id,
      amount_paise: requestedAmount,
      currency,
      invoice_number: bill.invoice_number,
    });
  } catch (err) {
    return jsonResponse({
      error: err instanceof Error ? err.message : "Server error",
    }, 500);
  }
});
