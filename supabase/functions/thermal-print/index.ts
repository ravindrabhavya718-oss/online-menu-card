import {
  corsHeaders,
  getAuthenticatedStaff,
  getServiceClient,
  jsonResponse,
} from '../_shared/cors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const staff = await getAuthenticatedStaff(req);
    if (!staff || !['owner', 'manager', 'cashier'].includes(staff.role_code)) {
      return jsonResponse({ error: 'Unauthorized for thermal printing' }, 403);
    }

    const body = await req.json();
    const billId = String(body.bill_id ?? '');
    const format = ['58mm', '80mm', 'a4'].includes(body.format) ? body.format : '80mm';
    if (!billId) return jsonResponse({ error: 'bill_id is required' }, 400);

    const supabase = getServiceClient();
    const { data: bill, error } = await supabase
      .from('bills')
      .select('*, bill_items(*), dining_tables(table_code, display_name)')
      .eq('id', billId)
      .single();

    if (error || !bill) return jsonResponse({ error: 'Invoice not found' }, 404);

    // Increment reprint_count auditably if already printed
    const isDuplicate = Number(bill.reprint_count ?? 0) > 0 || Boolean(body.is_reprint);
    await supabase
      .from('bills')
      .update({ reprint_count: Number(bill.reprint_count ?? 0) + 1 })
      .eq('id', billId);

    const bridgeUrl = Deno.env.get('THERMAL_PRINTER_BRIDGE_URL');
    const bridgeToken = Deno.env.get('THERMAL_PRINTER_BRIDGE_TOKEN');

    if (!bridgeUrl) {
      return jsonResponse({
        bridge_configured: false,
        status: 'browser_print_fallback',
        duplicate_copy: isDuplicate,
        format,
        message: 'Hardware ESC/POS print bridge URL is not configured; proceed with browser print dialog.',
      });
    }

    const bridgeRes = await fetch(bridgeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(bridgeToken ? { Authorization: `Bearer ${bridgeToken}` } : {}),
      },
      body: JSON.stringify({
        format,
        duplicate_copy: isDuplicate,
        bill,
      }),
    });

    if (!bridgeRes.ok) {
      return jsonResponse({ error: 'Thermal printer bridge rejected print job' }, 502);
    }

    return jsonResponse({ bridge_configured: true, printed: true, duplicate_copy: isDuplicate });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Print dispatch failed' }, 500);
  }
});
