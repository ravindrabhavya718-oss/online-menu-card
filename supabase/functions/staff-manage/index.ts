import {
  corsHeaders,
  getAuthenticatedStaff,
  getServiceClient,
  jsonResponse,
} from "../_shared/cors.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const actor = await getAuthenticatedStaff(req);
    if (!actor || actor.role_code !== "owner") {
      return jsonResponse({
        error: "Only the restaurant owner can manage staff accounts.",
      }, 403);
    }

    const body = await req.json();
    const action = String(body.action ?? "");
    const supabase = getServiceClient();

    if (action === "create_staff") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");
      const fullName = String(body.full_name ?? "").trim();
      const roleCode = String(body.role_code ?? "waiter");
      const phone = String(body.phone ?? "").trim();
      const stationId = body.assigned_station_id
        ? String(body.assigned_station_id)
        : null;

      if (!email || password.length < 8 || !fullName) {
        return jsonResponse({
          error: "Valid email, full_name, and password (8+ chars) required.",
        }, 400);
      }
      if (
        !["owner", "manager", "cashier", "kitchen", "waiter"].includes(roleCode)
      ) {
        return jsonResponse({ error: "Invalid role_code" }, 400);
      }

      const { data: createdUser, error: authErr } = await supabase.auth.admin
        .createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { full_name: fullName, role_code: roleCode },
        });

      if (authErr || !createdUser.user) {
        return jsonResponse({
          error: authErr?.message ?? "Could not create auth user",
        }, 400);
      }

      const { data: profile, error: profErr } = await supabase
        .from("profiles")
        .insert({
          id: createdUser.user.id,
          full_name: fullName,
          email,
          phone,
          role_code: roleCode,
          assigned_station_id: stationId,
          is_active: true,
        })
        .select()
        .single();

      if (profErr) return jsonResponse({ error: profErr.message }, 400);

      await supabase.from("audit_logs").insert({
        actor_id: actor.id,
        actor_role: actor.role_code,
        action: "staff.created",
        entity_type: "profiles",
        entity_id: profile.id,
        after_state: { email, role_code: roleCode },
      });

      return jsonResponse({ profile }, 201);
    }

    if (action === "update_role_status") {
      const targetId = String(body.staff_id ?? "");
      const roleCode = body.role_code ? String(body.role_code) : undefined;
      const isActive = typeof body.is_active === "boolean"
        ? body.is_active
        : undefined;
      if (!targetId) return jsonResponse({ error: "staff_id required" }, 400);
      if (targetId === actor.id && isActive === false) {
        return jsonResponse({
          error: "Owner cannot deactivate their own active account.",
        }, 400);
      }

      const patch: Record<string, unknown> = {};
      if (roleCode) patch.role_code = roleCode;
      if (isActive !== undefined) patch.is_active = isActive;

      const { data: updated, error: updErr } = await supabase
        .from("profiles")
        .update(patch)
        .eq("id", targetId)
        .select()
        .single();

      if (updErr) return jsonResponse({ error: updErr.message }, 400);
      return jsonResponse({ profile: updated });
    }

    return jsonResponse({ error: "Unknown action" }, 400);
  } catch (err) {
    return jsonResponse({
      error: err instanceof Error ? err.message : "Staff management error",
    }, 500);
  }
});
