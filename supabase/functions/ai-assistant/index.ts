import {
  corsHeaders,
  getAuthenticatedStaff,
  getServiceClient,
  jsonResponse,
  verifyGuestSessionToken,
} from "../_shared/cors.ts";

/**
 * Optional AI Assistant Edge Function.
 * Guardrails:
 * 1. Safely disabled until AI_API_KEY is configured in server environment.
 * 2. AI NEVER alters prices, taxes, invoices, payments, or order totals.
 * 3. Translation suggestions are written as 'pending_approval' requiring owner sign-off.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const apiKey = Deno.env.get("AI_API_KEY");
  const endpoint = Deno.env.get("AI_API_ENDPOINT");
  if (!apiKey || !endpoint) {
    return jsonResponse(
      {
        configured: false,
        status: "disabled_awaiting_credentials",
        message:
          "AI features are safely disabled until AI_API_KEY and AI_API_ENDPOINT are configured.",
      },
      503,
    );
  }

  try {
    const body = await req.json();
    const action = String(body.action ?? "");
    const guestVerified = await verifyGuestSessionToken(
      req.headers.get("x-guest-session"),
    );
    const staff = guestVerified ? null : await getAuthenticatedStaff(req);

    if (!guestVerified && !staff) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const supabase = getServiceClient();

    if (action === "translate_menu") {
      if (!staff || !["owner", "manager"].includes(staff.role_code)) {
        return jsonResponse({
          error: "Only owner or manager can request AI menu translations.",
        }, 403);
      }
      const entityType = String(body.entity_type ?? "menu_item");
      const entityId = String(body.entity_id ?? "");
      const titleEn = String(body.title_en ?? "");
      const descEn = String(body.description_en ?? "");
      const targetLang = String(body.target_language ?? "te");
      if (!["te", "hi"].includes(targetLang) || !entityId || !titleEn) {
        return jsonResponse({ error: "Invalid translation request" }, 400);
      }

      const langLabel = targetLang === "te" ? "Telugu" : "Hindi";
      const prompt =
        `Translate this restaurant menu entry into natural luxury hospitality ${langLabel}. Return strict JSON {"title": "...", "description": "..."}. Do NOT include prices or numbers. Title: ${titleEn}. Description: ${descEn}`;

      const res = await fetch(`${endpoint}?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      });
      const aiPayload = await res.json();
      const rawText = aiPayload?.candidates?.[0]?.content?.parts?.[0]?.text ??
        "{}";
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      const parsed = jsonMatch
        ? JSON.parse(jsonMatch[0])
        : { title: titleEn, description: descEn };

      // Save with pending_approval so owner approval is mandatory before publication
      const { data: saved, error: saveErr } = await supabase
        .from("menu_translations")
        .upsert(
          {
            entity_type: entityType,
            entity_id: entityId,
            language_code: targetLang,
            title: String(parsed.title ?? titleEn),
            description: String(parsed.description ?? ""),
            translation_status: "pending_approval",
            is_ai_generated: true,
            approved_by: null,
            approved_at: null,
          },
          { onConflict: "entity_type,entity_id,language_code" },
        )
        .select()
        .single();

      if (saveErr) return jsonResponse({ error: saveErr.message }, 400);
      return jsonResponse({ status: "pending_approval", suggestion: saved });
    }

    if (action === "dish_suggestions" || action === "natural_search") {
      const query = String(body.query ?? "").slice(0, 200);
      const { data: items } = await supabase
        .from("menu_items")
        .select("id, sku, dietary_type, spice_level, is_popular")
        .eq("is_archived", false)
        .eq("is_available", true)
        .limit(40);

      const prompt =
        `Given this guest dining request: "${query}", rank up to 4 matching menu item IDs from this catalog JSON without changing prices: ${
          JSON.stringify(items ?? [])
        }. Return strict JSON {"recommended_ids": ["..."], "reason": "..."}`;
      const res = await fetch(`${endpoint}?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      });
      const aiPayload = await res.json();
      const rawText = aiPayload?.candidates?.[0]?.content?.parts?.[0]?.text ??
        "{}";
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      const parsed = jsonMatch
        ? JSON.parse(jsonMatch[0])
        : { recommended_ids: [], reason: "" };
      return jsonResponse({ configured: true, ...parsed });
    }

    return jsonResponse({ error: "Unsupported AI action" }, 400);
  } catch (err) {
    return jsonResponse({
      error: err instanceof Error ? err.message : "AI assistant error",
    }, 500);
  }
});
