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

function formatMoney(paise: number, symbol = "INR "): string {
  const safePrefix = symbol === "₹" ? "INR " : `${symbol} `;
  return `${safePrefix}${(paise / 100).toFixed(2)}`;
}

function escapePdfText(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function buildMinimalPdf(lines: string[]): Uint8Array {
  const pageWidth = 595;
  const pageHeight = 842;
  const startY = 790;
  const lineHeight = 14;

  const streamOps: string[] = ["BT", "/F1 10 Tf"];
  let y = startY;
  for (let i = 0; i < lines.length; i++) {
    if (y < 48) break;
    const isHeader = i === 0;
    if (isHeader) {
      streamOps.push("/F2 15 Tf");
    } else if (i === 1) {
      streamOps.push("/F1 10 Tf");
    }
    streamOps.push(`1 0 0 1 48 ${y} Tm (${escapePdfText(lines[i])}) Tj`);
    y -= isHeader ? 20 : lineHeight;
  }
  streamOps.push("ET");
  const contentStream = streamOps.join("\n");

  const objects: string[] = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >> endobj`,
    `4 0 obj << /Length ${contentStream.length} >> stream\n${contentStream}\nendstream endobj`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Courier >> endobj",
    "6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += `${obj}\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${
    objects.length + 1
  } /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST" && req.method !== "GET") {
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

    const url = new URL(req.url);
    const billId = req.method === "GET"
      ? url.searchParams.get("bill_id") ?? ""
      : String((await req.json()).bill_id ?? "");

    if (!billId) return jsonResponse({ error: "bill_id is required" }, 400);

    const supabase = getServiceClient();
    const { data: bill, error } = await supabase
      .from("bills")
      .select(
        "*, dining_tables(table_code, display_name), bill_items(*), payments(*)",
      )
      .eq("id", billId)
      .single();

    if (error || !bill) {
      return jsonResponse({ error: "Invoice not found" }, 404);
    }
    if (
      guestVerified &&
      !isGuestSessionBoundToBill(guestVerified.sessionId, bill.table_session_id)
    ) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }

    const snap = (bill.restaurant_snapshot ?? {}) as Record<string, string>;
    const tableInfo = Array.isArray(bill.dining_tables)
      ? bill.dining_tables[0]
      : bill.dining_tables;
    const isReprint = Number(bill.reprint_count ?? 0) > 0;
    const lines: string[] = [
      `${snap.brand_name ?? "RK RESTAURANT – Since 1971"}  ${
        isReprint ? "[DUPLICATE COPY]" : ""
      }`.trim(),
      snap.address ? `Address: ${snap.address}` : "Address: Not Configured",
      snap.phone ? `Phone: ${snap.phone}` : "",
      snap.tax_registration_number
        ? `${
          snap.tax_registration_label || "Tax Reg"
        }: ${snap.tax_registration_number}`
        : "",
      "------------------------------------------------------------",
      `Invoice: ${bill.invoice_number}   Status: ${
        String(bill.status).toUpperCase()
      }`,
      `Date: ${new Date(bill.finalized_at ?? bill.created_at).toISOString()}`,
      `Table: ${tableInfo?.table_code ?? ""} (${
        tableInfo?.display_name ?? ""
      })`,
      "------------------------------------------------------------",
      "Item                               Qty      Rate       Total",
      "------------------------------------------------------------",
    ].filter(Boolean);

    for (const item of bill.bill_items ?? []) {
      const name = String(item.item_name_snapshot).slice(0, 32).padEnd(32, " ");
      const qty = String(item.quantity).padStart(3, " ");
      const rate = formatMoney(item.unit_price_paise, snap.currency_symbol)
        .padStart(10, " ");
      const tot = formatMoney(item.line_total_paise, snap.currency_symbol)
        .padStart(11, " ");
      lines.push(`${name} ${qty} ${rate} ${tot}`);
    }

    lines.push("------------------------------------------------------------");
    lines.push(
      `Original food subtotal: ${
        formatMoney(bill.subtotal_paise, snap.currency_symbol)
      }`,
    );
    if (bill.discount_paise > 0) {
      lines.push(
        `Discount:          -${
          formatMoney(bill.discount_paise, snap.currency_symbol)
        }`,
      );
    }
    if (Number(bill.loyalty_discount_paise ?? 0) > 0) {
      lines.push(
        `${bill.loyalty_reward_label || "RK Rewards benefit"}: -${
          formatMoney(bill.loyalty_discount_paise, snap.currency_symbol)
        }`,
      );
    }
    if (bill.taxable_paise !== null) {
      lines.push(
        `Taxable value:      ${
          formatMoney(bill.taxable_paise, snap.currency_symbol)
        }`,
      );
    }
    if (bill.service_charge_paise > 0) {
      lines.push(
        `Service Charge:     ${
          formatMoney(bill.service_charge_paise, snap.currency_symbol)
        }`,
      );
    }
    for (const tax of bill.tax_breakdown ?? []) {
      lines.push(
        `${tax.name} (${(tax.rate_bps / 100).toFixed(2)}%${
          tax.inclusive ? ", included" : ""
        }): ${formatMoney(tax.amount_paise, snap.currency_symbol)}`,
      );
    }
    if (bill.loyalty_reward_id) {
      lines.push(`RK Rewards ID:       ${bill.loyalty_reward_id}`);
    }
    lines.push(
      `GRAND TOTAL:        ${
        formatMoney(bill.grand_total_paise, snap.currency_symbol)
      }`,
    );
    lines.push(
      `Amount Paid:        ${
        formatMoney(bill.amount_paid_paise, snap.currency_symbol)
      }`,
    );
    lines.push(
      `Outstanding:        ${
        formatMoney(bill.outstanding_paise, snap.currency_symbol)
      }`,
    );
    lines.push("------------------------------------------------------------");

    for (const p of bill.payments ?? []) {
      lines.push(
        `Payment [${p.method}] ${
          formatMoney(p.amount_paise, snap.currency_symbol)
        } Ref: ${p.gateway_payment_id ?? p.id.slice(0, 8)}`,
      );
    }

    lines.push("------------------------------------------------------------");
    lines.push(snap.invoice_footer ?? "Thank you for dining with us.");

    const pdfBytes = buildMinimalPdf(lines);
    return new Response(pdfBytes as unknown as BodyInit, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/pdf",
        "Content-Disposition":
          `attachment; filename="${bill.invoice_number}.pdf"`,
      },
    });
  } catch (err) {
    return jsonResponse({
      error: err instanceof Error ? err.message : "PDF generation failed",
    }, 500);
  }
});
