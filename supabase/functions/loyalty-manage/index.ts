import {
  corsHeaders,
  getAuthenticatedStaff,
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
    const body = await req.json();
    const action = String(body.action ?? "");
    const supabase = getServiceClient();

    if (action === "bind_customer") {
      const guestToken = req.headers.get("x-guest-session");
      const verified = await verifyGuestSessionToken(guestToken);
      if (!verified) {
        return jsonResponse({ error: "Invalid table session." }, 401);
      }
      const authHeader = req.headers.get("Authorization");
      if (!authHeader?.startsWith("Bearer ")) {
        return jsonResponse(
          { error: "Customer authentication required." },
          401,
        );
      }
      const jwt = authHeader.slice(7);
      const { data: userData, error: userError } = await supabase.auth.getUser(
        jwt,
      );
      if (userError || !userData.user) {
        return jsonResponse(
          { error: "Customer authentication required." },
          401,
        );
      }
      const customerMetadata = userData.user.user_metadata ?? {};
      const customerName = String(
        customerMetadata.full_name ?? customerMetadata.name ??
          userData.user.email ?? "Customer",
      ).trim() || "Customer";
      const { error: accountError } = await supabase
        .from("loyalty_accounts")
        .upsert(
          {
            customer_user_id: userData.user.id,
            customer_name: customerName,
            email: userData.user.email ?? "",
          },
          { onConflict: "customer_user_id" },
        );
      if (accountError) {
        return jsonResponse(
          { error: "Unable to initialize the Google loyalty account." },
          500,
        );
      }
      const { data: sessionData, error: sessionError } = await supabase
        .from("table_sessions")
        .select("customer_user_id")
        .eq("id", verified.sessionId)
        .maybeSingle();
      if (sessionError || !sessionData) {
        return jsonResponse({ error: "Table session not found." }, 404);
      }
      if (
        sessionData.customer_user_id &&
        sessionData.customer_user_id !== userData.user.id
      ) {
        return jsonResponse(
          {
            error: "This table session is already linked to another customer.",
          },
          409,
        );
      }
      const { data: boundSession, error } = await supabase
        .from("table_sessions")
        .update({ customer_user_id: userData.user.id })
        .eq("id", verified.sessionId)
        .or(
          `customer_user_id.is.null,customer_user_id.eq.${userData.user.id}`,
        )
        .in("status", ["open", "bill_requested", "settled"])
        .select("id")
        .maybeSingle();
      if (error) return jsonResponse({ error: error.message }, 400);
      if (!boundSession) {
        return jsonResponse(
          { error: "This table session could not be linked to your account." },
          409,
        );
      }
      return jsonResponse({ bound: true });
    }

    if (
      action === "get_card" || action === "refresh_card" ||
      action === "get_notifications"
    ) {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader?.startsWith("Bearer ")) {
        return jsonResponse(
          { error: "Customer authentication required." },
          401,
        );
      }
      const jwt = authHeader.slice(7);
      const { data: userData, error: userError } = await supabase.auth.getUser(
        jwt,
      );
      if (userError || !userData.user) {
        return jsonResponse(
          { error: "Customer authentication required." },
          401,
        );
      }
      const customerId = userData.user.id;
      const metadata = userData.user.user_metadata ?? {};
      const customerName = String(
        metadata.full_name ?? metadata.name ?? userData.user.email ??
          "Customer",
      ).trim();
      if (action !== "refresh_card") {
        const { error: accountError } = await supabase
          .from("loyalty_accounts")
          .upsert(
            {
              customer_user_id: customerId,
              customer_name: customerName || "Customer",
              email: userData.user.email ?? "",
            },
            { onConflict: "customer_user_id" },
          );
        if (accountError) {
          return jsonResponse(
            { error: "Unable to initialize loyalty account." },
            500,
          );
        }
      }

      const { data: account, error: accountReadError } = await supabase
        .from("loyalty_accounts")
        .select(
          "id, customer_user_id, customer_name, email, masked_phone, is_suspended, created_at",
        )
        .eq("customer_user_id", customerId)
        .single();
      if (accountReadError || !account) {
        return jsonResponse({ error: "Unable to load loyalty account." }, 500);
      }

      const { data: activeCycle, error: cycleReadError } = await supabase
        .from("loyalty_cycles")
        .select("id, program_version, stamps_required_snapshot")
        .eq("loyalty_account_id", account.id)
        .in("status", ["STARTED", "IN_PROGRESS", "REWARD_UNLOCKED"])
        .maybeSingle();
      if (cycleReadError) {
        return jsonResponse({ error: "Unable to load loyalty progress." }, 500);
      }
      if (!activeCycle && action === "refresh_card") {
        return jsonResponse(
          {
            error:
              "Saved loyalty progress is unavailable. Reload your loyalty card.",
          },
          500,
        );
      }
      if (!activeCycle && action !== "refresh_card") {
        const { error: cycleCreateError } = await supabase.rpc(
          "start_loyalty_cycle",
          { p_loyalty_account_id: account.id },
        );
        if (cycleCreateError) {
          return jsonResponse(
            { error: cycleCreateError.message },
            409,
          );
        }
      }

      const [
        cyclesResult,
        stampsResult,
        rewardsResult,
        redemptionsResult,
        notificationsResult,
      ] = await Promise.all([
        supabase
          .from("loyalty_cycles")
          .select("*")
          .eq("loyalty_account_id", account.id)
          .order("cycle_number", { ascending: false }),
        supabase
          .from("loyalty_stamps")
          .select("*")
          .eq("loyalty_account_id", account.id)
          .order("awarded_at", { ascending: false }),
        supabase
          .from("loyalty_rewards")
          .select("*")
          .eq("loyalty_account_id", account.id)
          .order("unlocked_at", { ascending: false }),
        supabase
          .from("loyalty_redemptions")
          .select("*")
          .eq("loyalty_account_id", account.id)
          .order("redeemed_at", { ascending: false }),
        supabase
          .from("loyalty_notifications")
          .select("*")
          .eq("loyalty_account_id", account.id)
          .order("created_at", { ascending: false })
          .limit(20),
      ]);
      if (
        cyclesResult.error || stampsResult.error || rewardsResult.error ||
        redemptionsResult.error || notificationsResult.error
      ) {
        return jsonResponse(
          { error: "Unable to load loyalty history." },
          500,
        );
      }
      const { data: settings, error: settingsError } = await supabase
        .from("loyalty_settings")
        .select("*")
        .eq("singleton_key", true)
        .maybeSingle();
      if (settingsError) {
        return jsonResponse(
          { error: "Unable to load loyalty settings." },
          500,
        );
      }
      const { data: cycles } = cyclesResult;
      const { data: stamps } = stampsResult;
      const { data: rewards } = rewardsResult;
      const { data: redemptions } = redemptionsResult;
      const { data: notifications } = notificationsResult;
      const cycle = (cycles ?? []).find((item) =>
        ["STARTED", "IN_PROGRESS", "REWARD_UNLOCKED"].includes(item.status)
      ) ?? null;

      if (action === "get_notifications") {
        const { error: markReadError } = await supabase
          .from("loyalty_notifications")
          .update({ is_read: true })
          .eq("loyalty_account_id", account.id);
        if (markReadError) {
          return jsonResponse(
            { error: "Unable to mark notifications as read." },
            500,
          );
        }
        return jsonResponse({ notifications: notifications ?? [] });
      }

      return jsonResponse({
        account,
        cycle,
        stamps: stamps ?? [],
        rewards: rewards ?? [],
        redemptions: redemptions ?? [],
        notifications: notifications ?? [],
        settings: settings
          ? {
            stamps_required: cycle?.stamps_required_snapshot ??
              settings.stamps_required,
            active_program_version: cycle?.program_version ??
              settings.new_cycle_program_version,
            new_cycle_program_version: settings.new_cycle_program_version,
            new_cycle_reward_schedule: settings.new_cycle_reward_schedule,
            discount_type: settings.discount_type,
            discount_value: settings.discount_value,
            minimum_bill_paise: settings.minimum_bill_paise,
            maximum_discount_paise: settings.maximum_discount_paise,
            validity_days: settings.validity_days,
            is_configured: settings.is_configured,
          }
          : null,
      });
    }

    const staff = await getAuthenticatedStaff(req);
    if (!staff) {
      return jsonResponse({ error: "Staff authentication required." }, 401);
    }

    if (action === "get_session_loyalty") {
      if (!["owner", "manager", "cashier"].includes(staff.role_code)) {
        return jsonResponse({
          error: "Not authorized to inspect session loyalty.",
        }, 403);
      }
      const { data: session, error: sessionError } = await supabase
        .from("table_sessions")
        .select("customer_user_id")
        .eq("id", String(body.table_session_id ?? ""))
        .maybeSingle();
      if (sessionError) {
        return jsonResponse({ error: sessionError.message }, 400);
      }
      if (!session) {
        return jsonResponse({ error: "Table session not found." }, 404);
      }
      const { data: stamp, error: stampError } = await supabase
        .from("loyalty_stamps")
        .select("id")
        .eq("table_session_id", String(body.table_session_id ?? ""))
        .maybeSingle();
      if (stampError) {
        return jsonResponse({ error: stampError.message }, 500);
      }
      const { data: settings, error: settingsError } = await supabase
        .from("loyalty_settings")
        .select(
          "minimum_bill_paise, eligible_category_ids, eligible_menu_item_ids",
        )
        .eq("singleton_key", true)
        .maybeSingle();
      if (settingsError) {
        return jsonResponse({ error: settingsError.message }, 500);
      }
      const { data: activeBill, error: billError } = await supabase
        .from("bills")
        .select("loyalty_reward_id, loyalty_reward_label, loyalty_discount_paise")
        .eq("table_session_id", String(body.table_session_id ?? ""))
        .in("status", ["finalized", "partially_paid", "paid"])
        .maybeSingle();
      if (billError) {
        return jsonResponse({ error: billError.message }, 500);
      }
      if (!session?.customer_user_id) {
        return jsonResponse({
          customer_user_id: null,
          reward_id: null,
          applied_reward_id: activeBill?.loyalty_reward_id ?? null,
          applied_reward_label: activeBill?.loyalty_reward_label ?? null,
          applied_discount_paise: activeBill?.loyalty_discount_paise ?? 0,
          reward_minimum_bill_paise: settings?.minimum_bill_paise ?? 0,
          reward_label: null,
          reward_discount_paise_preview: 0,
          eligible_subtotal_paise: 0,
          stamp_awarded: Boolean(stamp),
        });
      }
      const { data: account, error: accountError } = await supabase
        .from("loyalty_accounts")
        .select("id, customer_name, email, is_suspended")
        .eq("customer_user_id", session.customer_user_id)
        .maybeSingle();
      if (accountError) {
        return jsonResponse({ error: accountError.message }, 400);
      }
      if (!account) {
        return jsonResponse({
          customer_user_id: session.customer_user_id,
          customer_name: null,
          customer_email: null,
          reward_id: null,
          applied_reward_id: activeBill?.loyalty_reward_id ?? null,
          applied_reward_label: activeBill?.loyalty_reward_label ?? null,
          applied_discount_paise: activeBill?.loyalty_discount_paise ?? 0,
          reward_minimum_bill_paise: settings?.minimum_bill_paise ?? 0,
          reward_label: null,
          reward_discount_paise_preview: 0,
          eligible_subtotal_paise: 0,
          stamp_awarded: Boolean(stamp),
        });
      }
      const rewardLookup = account.is_suspended
        ? { data: null, error: null }
        : await supabase
          .from("loyalty_rewards")
          .select(
            "id, minimum_bill_paise, reward_type, discount_type, discount_value, maximum_discount_paise, free_menu_item_id, milestone_visit",
          )
          .eq("loyalty_account_id", account.id)
          .eq("status", "UNLOCKED")
          .is("reserved_bill_id", null)
          .or(`expires_at.is.null,expires_at.gte.${new Date().toISOString()}`)
          .order("unlocked_at", { ascending: true })
          .order("id", { ascending: true })
          .limit(1)
          .maybeSingle();
      const { data: reward, error: rewardError } = rewardLookup;
      if (rewardError) return jsonResponse({ error: rewardError.message }, 400);
      let eligibleSubtotalPaise = 0;
      let rewardDiscountPaisePreview = 0;
      if (reward) {
        const { data: orders, error: ordersError } = await supabase
          .from("orders")
          .select("id")
          .eq("table_session_id", String(body.table_session_id ?? ""))
          .neq("status", "CANCELLED");
        if (ordersError) {
          return jsonResponse({ error: ordersError.message }, 500);
        }
        const orderIds = (orders ?? []).map((order) => order.id);
        if (orderIds.length > 0) {
          const { data: items, error: itemsError } = await supabase
            .from("order_items")
            .select(
              "id, menu_item_id, line_total_paise, unit_price_paise_snapshot, created_at",
            )
            .in("order_id", orderIds)
            .neq("kitchen_status", "CANCELLED")
            .order("created_at", { ascending: true })
            .order("id", { ascending: true });
          if (itemsError) {
            return jsonResponse({ error: itemsError.message }, 500);
          }
          const categoryIds = Array.isArray(settings?.eligible_category_ids)
            ? settings.eligible_category_ids
            : [];
          const eligibleMenuItemIds = Array.isArray(
              settings?.eligible_menu_item_ids,
            )
            ? settings.eligible_menu_item_ids
            : [];
          if (categoryIds.length === 0 && eligibleMenuItemIds.length === 0) {
            eligibleSubtotalPaise = (items ?? []).reduce(
              (sum, item) => sum + item.line_total_paise,
              0,
            );
          } else {
            const menuItemIds = [
              ...new Set(
                (items ?? [])
                  .map((item) => item.menu_item_id)
                  .filter((id): id is string => Boolean(id)),
              ),
            ];
            const { data: menuItems, error: menuError } = menuItemIds.length > 0
              ? await supabase
                .from("menu_items")
                .select("id, category_id")
                .in("id", menuItemIds)
              : { data: [], error: null };
            if (menuError) {
              return jsonResponse({ error: menuError.message }, 500);
            }
            const categoryByItemId = new Map(
              (menuItems ?? []).map((item) => [item.id, item.category_id]),
            );
            eligibleSubtotalPaise = (items ?? []).reduce((sum, item) => {
              const eligible =
                eligibleMenuItemIds.includes(item.menu_item_id) ||
                categoryIds.includes(categoryByItemId.get(item.menu_item_id));
              return eligible ? sum + item.line_total_paise : sum;
            }, 0);
          }
          if (eligibleSubtotalPaise >= reward.minimum_bill_paise) {
            if (reward.reward_type === "free_item") {
              rewardDiscountPaisePreview = (items ?? []).find((item) =>
                item.menu_item_id === reward.free_menu_item_id
              )?.unit_price_paise_snapshot ?? 0;
            } else if (reward.discount_type === "percentage") {
              rewardDiscountPaisePreview = Math.round(
                eligibleSubtotalPaise * reward.discount_value / 100,
              );
            } else {
              rewardDiscountPaisePreview = reward.discount_value;
            }
            if (reward.maximum_discount_paise > 0) {
              rewardDiscountPaisePreview = Math.min(
                rewardDiscountPaisePreview,
                reward.maximum_discount_paise,
              );
            }
            rewardDiscountPaisePreview = Math.min(
              Math.max(rewardDiscountPaisePreview, 0),
              eligibleSubtotalPaise,
            );
          }
        }
      }
      return jsonResponse({
        customer_user_id: session.customer_user_id,
        customer_name: account.customer_name,
        customer_email: account.email,
        reward_id: reward?.id ?? null,
        applied_reward_id: activeBill?.loyalty_reward_id ?? null,
        applied_reward_label: activeBill?.loyalty_reward_label ?? null,
        applied_discount_paise: activeBill?.loyalty_discount_paise ?? 0,
        reward_minimum_bill_paise: reward?.minimum_bill_paise ??
          settings?.minimum_bill_paise ?? 0,
        reward_type: reward?.reward_type ?? null,
        reward_discount_type: reward?.discount_type ?? null,
        reward_discount_value: reward?.discount_value ?? 0,
        reward_maximum_discount_paise: reward?.maximum_discount_paise ?? 0,
        reward_free_menu_item_id: reward?.free_menu_item_id ?? null,
        reward_milestone_visit: reward?.milestone_visit ?? null,
        reward_label: reward
          ? reward.reward_type === "free_item"
            ? "Free dessert"
            : reward.discount_type === "percentage"
            ? `${reward.discount_value}% RK Rewards discount`
            : "RK Rewards discount"
          : null,
        reward_discount_paise_preview: rewardDiscountPaisePreview,
        eligible_subtotal_paise: eligibleSubtotalPaise,
        stamp_awarded: Boolean(stamp),
      });
    }

    if (action === "award_stamp") {
      if (
        !["owner", "manager", "cashier"].includes(staff.role_code)
      ) {
        return jsonResponse({
          error: "Not authorized to award loyalty stamps.",
        }, 403);
      }
      const { data, error } = await supabase.rpc(
        "award_loyalty_stamp_after_payment",
        {
          p_table_session_id: String(body.table_session_id ?? ""),
          p_order_id: String(body.order_id ?? ""),
          p_bill_id: String(body.bill_id ?? ""),
          p_customer_user_id: String(body.customer_user_id ?? ""),
          p_actor_id: staff.id,
        },
      );
      if (error) return jsonResponse({ error: error.message }, 400);
      return jsonResponse({ result: data });
    }

    if (action === "redeem_reward") {
      return jsonResponse(
        {
          error:
            "Rewards are applied during invoice finalization and redeemed only when the bill is fully paid.",
        },
        409,
      );
    }

    if (action === "configure") {
      if (staff.role_code !== "owner") {
        return jsonResponse({
          error: "Only the owner can configure loyalty.",
        }, 403);
      }
      const stampsRequired = 6;
      const discountType = "percentage";
      const discountValue = 50;
      const minimumBillPaise = Number(body.minimum_bill_paise ?? 0);
      const validityDays = Number(body.validity_days ?? 30);
      const dessertMenuItemId = String(body.dessert_menu_item_id ?? "");
      const uuidPattern =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (
        !Number.isInteger(minimumBillPaise) || minimumBillPaise < 0 ||
        !Number.isInteger(validityDays) || validityDays < 1 ||
        !uuidPattern.test(dessertMenuItemId)
      ) {
        return jsonResponse(
          {
            error:
              "Select an available dessert menu item and provide valid minimum-bill and reward-validity settings.",
          },
          400,
        );
      }
      const { data: dessertMenuItem, error: dessertLookupError } = await supabase
        .from("menu_items")
        .select("id, category_id")
        .eq("id", dessertMenuItemId)
        .eq("is_available", true)
        .eq("is_archived", false)
        .maybeSingle();
      if (dessertLookupError) {
        return jsonResponse({ error: dessertLookupError.message }, 500);
      }
      if (!dessertMenuItem) {
        return jsonResponse({
          error:
            "The selected dessert is not currently available. Publish an available menu item before activating the five-visit program.",
        }, 400);
      }
      const { data: dessertCategory, error: categoryLookupError } = await supabase
        .from("categories")
        .select("slug")
        .eq("id", dessertMenuItem.category_id)
        .eq("is_active", true)
        .maybeSingle();
      if (categoryLookupError) {
        return jsonResponse({ error: categoryLookupError.message }, 500);
      }
      if (!dessertCategory || !/(dessert|sweet)/i.test(dessertCategory.slug)) {
        return jsonResponse({
          error:
            "The selected item must belong to an active Dessert or Sweets menu category.",
        }, 400);
      }
      const rewardSchedule = {
        version: 2,
        stamps_required: 5,
        minimum_bill_paise: minimumBillPaise,
        validity_days: validityDays,
        rewards: [
          {
            visit: 1,
            kind: "discount",
            discount_type: "percentage",
            discount_value: 10,
            maximum_discount_paise: 0,
          },
          {
            visit: 2,
            kind: "discount",
            discount_type: "percentage",
            discount_value: 20,
            maximum_discount_paise: 0,
          },
          {
            visit: 3,
            kind: "free_item",
            free_menu_item_id: dessertMenuItemId,
          },
          {
            visit: 5,
            kind: "discount",
            discount_type: "percentage",
            discount_value: 50,
            maximum_discount_paise: 30000,
          },
        ],
      };
      const { error } = await supabase
        .from("loyalty_settings")
        .update({
          stamps_required: stampsRequired,
          discount_type: discountType,
          discount_value: discountValue,
          minimum_bill_paise: minimumBillPaise,
          maximum_discount_paise: 0,
          validity_days: validityDays,
          eligible_category_ids: Array.isArray(body.eligible_category_ids)
            ? body.eligible_category_ids
            : [],
          eligible_menu_item_ids: Array.isArray(body.eligible_menu_item_ids)
            ? body.eligible_menu_item_ids
            : [],
          applies_to_next_bill: true,
          can_combine_discounts: false,
          is_configured: true,
          new_cycle_program_version: 2,
          new_cycle_reward_schedule: rewardSchedule,
          updated_by: staff.id,
          updated_at: new Date().toISOString(),
        })
        .eq("singleton_key", true);
      if (error) return jsonResponse({ error: error.message }, 400);
      const { error: auditError } = await supabase.from("audit_logs").insert({
        actor_id: staff.id,
        actor_role: staff.role_code,
        action: "loyalty.settings.updated",
        entity_type: "loyalty_settings",
        entity_id: "singleton",
        after_state: {
          stamps_required: stampsRequired,
          discount_type: discountType,
          discount_value: discountValue,
          minimum_bill_paise: minimumBillPaise,
          maximum_discount_paise: 0,
          validity_days: validityDays,
          eligible_category_ids: Array.isArray(body.eligible_category_ids)
            ? body.eligible_category_ids
            : [],
          eligible_menu_item_ids: Array.isArray(body.eligible_menu_item_ids)
            ? body.eligible_menu_item_ids
            : [],
          applies_to_next_bill: true,
          can_combine_discounts: false,
          is_configured: true,
          new_cycle_program_version: 2,
          new_cycle_reward_schedule: rewardSchedule,
        },
      });
      if (auditError) {
        return jsonResponse({
          error:
            `Loyalty settings were saved, but the audit record failed: ${auditError.message}`,
        }, 500);
      }
      return jsonResponse({ configured: true });
    }

    if (action === "adjust") {
      if (staff.role_code !== "owner") {
        return jsonResponse({
          error: "Only the owner can adjust loyalty history.",
        }, 403);
      }
      const accountId = String(body.loyalty_account_id ?? "");
      const reason = String(body.reason ?? "").trim();
      const adjustmentType = String(body.adjustment_type ?? "");
      if (
        !accountId || reason.length < 3 ||
        !["ADD_STAMP", "REMOVE_STAMP", "SUSPEND", "UNSUSPEND"].includes(
          adjustmentType,
        )
      ) {
        return jsonResponse({
          error: "Valid loyalty account, adjustment, and reason are required.",
        }, 400);
      }
      const { data, error } = await supabase.rpc("adjust_loyalty_cycle", {
        p_loyalty_account_id: accountId,
        p_actor_id: staff.id,
        p_adjustment_type: adjustmentType,
        p_reason: reason,
      });
      if (error) return jsonResponse({ error: error.message }, 400);
      return jsonResponse({ result: data });
    }

    if (action === "reports") {
      if (!["owner", "manager"].includes(staff.role_code)) {
        return jsonResponse({
          error: "Only owner or manager can view loyalty reports.",
        }, 403);
      }
      const [accounts, stamps, rewards, redemptions, adjustments] =
        await Promise.all([
          supabase
            .from("loyalty_accounts")
            .select(
              "id, customer_user_id, customer_name, email, masked_phone, is_suspended, created_at",
            ),
          supabase.from("loyalty_stamps").select(
            "*, loyalty_accounts(customer_name, masked_phone)",
          ),
          supabase.from("loyalty_rewards").select("*"),
          supabase.from("loyalty_redemptions").select("*"),
          supabase.from("loyalty_adjustments").select("*").order("created_at", {
            ascending: false,
          }).limit(100),
        ]);
      return jsonResponse({
        accounts: accounts.data ?? [],
        stamps: stamps.data ?? [],
        rewards: rewards.data ?? [],
        redemptions: redemptions.data ?? [],
        adjustments: adjustments.data ?? [],
      });
    }

    return jsonResponse({ error: "Unknown loyalty action." }, 400);
  } catch (error) {
    return jsonResponse({
      error: error instanceof Error
        ? error.message
        : "Unexpected loyalty request error.",
    }, 500);
  }
});
