import {
  corsHeaders,
  getAuthenticatedStaff,
  getServiceClient,
  jsonResponse,
} from "../_shared/cors.ts";

const STAFF_ROLES = ["manager", "cashier", "waiter", "kitchen"] as const;
const ACCOUNT_STATUSES = ["active", "suspended", "deactivated"] as const;
const INVITATION_TTL_MS = 60 * 60 * 1000;

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function constantTimeEqual(left: string, right: string): boolean {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  if (leftBytes.length !== rightBytes.length) return false;
  let mismatch = 0;
  for (let index = 0; index < leftBytes.length; index += 1) {
    mismatch |= leftBytes[index] ^ rightBytes[index];
  }
  return mismatch === 0;
}

function configuredInvitationRedirect(): string | null {
  const redirect = Deno.env.get("STAFF_INVITE_REDIRECT_URL");
  if (!redirect) return null;
  try {
    const url = new URL(redirect);
    const secure = url.protocol === "https:" ||
      (url.protocol === "http:" && url.hostname === "localhost");
    if (!secure || !url.pathname.endsWith("/staff/accept-invite")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function isExistingAuthUserError(error: { code?: string; message: string }) {
  return error.code === "email_exists" ||
    /already (?:been )?registered|user already exists/i.test(error.message);
}

function emailConfigurationError() {
  return "Supabase Auth could not send the setup email. Configure a custom SMTP provider in Supabase Dashboard > Authentication > SMTP Settings with a verified sender email, SMTP host, port, username, and password, then retry.";
}

async function cleanupNewAuthUser(userId: string): Promise<string | null> {
  const { error } = await getServiceClient().auth.admin.deleteUser(userId);
  return error
    ? " The unused Auth user could not be removed; it has no staff profile and cannot access the portal. Remove it from Supabase Auth before retrying."
    : null;
}

async function getAuthenticatedUser(req: Request) {
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  const token = authorization.slice(7);
  const supabase = getServiceClient();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;
  const tokenParts = token.split(".");
  if (tokenParts.length !== 3) return null;
  try {
    const encodedPayload = tokenParts[1].replace(/-/g, "+").replace(/_/g, "/");
    const paddedPayload = encodedPayload.padEnd(
      encodedPayload.length + (4 - encodedPayload.length % 4) % 4,
      "=",
    );
    const payload = JSON.parse(atob(paddedPayload)) as {
      amr?: Array<{ method?: string }>;
    };
    const authenticationMethods = Array.isArray(payload.amr)
      ? payload.amr.map((entry) => entry.method ?? "")
      : [];
    return { user: data.user, authenticationMethods };
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "A JSON object is required." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON request body." }, 400);
  }

  const action = String(body.action ?? "");
  const supabase = getServiceClient();

  try {
    if (action === "owner_setup_status") {
      const { data: setup, error } = await supabase
        .from("owner_setup_state")
        .select("completed_at")
        .eq("singleton_key", true)
        .maybeSingle();
      if (error) {
        return jsonResponse({
          error: `Owner setup status could not be read from the database: ${error.message}`,
        }, 503);
      }
      const setupTokenConfigured = Boolean(Deno.env.get("OWNER_SETUP_TOKEN"));
      return jsonResponse({
        setup_complete: Boolean(setup?.completed_at),
        setup_token_configured: setupTokenConfigured,
      });
    }

    if (action === "setup_owner") {
      const setupToken = Deno.env.get("OWNER_SETUP_TOKEN");
      if (!setupToken) {
        return jsonResponse({
          error:
            "Owner setup is not configured. Set the OWNER_SETUP_TOKEN Edge Function secret first.",
        }, 503);
      }
      const { data: setup, error: setupReadError } = await supabase
        .from("owner_setup_state")
        .select("completed_at")
        .eq("singleton_key", true)
        .maybeSingle();
      if (setupReadError) {
        return jsonResponse({
          error: `Owner setup state could not be read: ${setupReadError.message}`,
        }, 503);
      }
      if (setup?.completed_at) {
        return jsonResponse({
          error: "First owner setup has already been completed.",
        }, 409);
      }

      const suppliedToken = String(body.setup_token ?? "");
      if (
        suppliedToken.length > 256 ||
        !constantTimeEqual(suppliedToken, setupToken)
      ) {
        return jsonResponse(
          { error: "Owner setup authorization failed." },
          403,
        );
      }

      const fullName = String(body.full_name ?? "").trim();
      const email = String(body.email ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");
      if (fullName.length < 2 || !isValidEmail(email) || password.length < 12) {
        return jsonResponse({
          error:
            "Enter a name, valid email, and password of at least 12 characters.",
        }, 400);
      }

      const { data: created, error: createError } = await supabase.auth.admin
        .createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { full_name: fullName },
        });
      if (createError || !created.user) {
        return jsonResponse({
          error: createError?.message ?? "Could not create the owner account.",
        }, 400);
      }

      const { error: completionError } = await supabase.rpc(
        "complete_first_owner_setup",
        {
          p_owner_id: created.user.id,
          p_full_name: fullName,
          p_email: email,
        },
      );
      if (completionError) {
        const cleanupError = await cleanupNewAuthUser(created.user.id);
        return jsonResponse({
          error: `${completionError.message}${cleanupError ?? ""}`,
        }, 409);
      }

      return jsonResponse({ created: true }, 201);
    }

    const actor = await getAuthenticatedStaff(req);
    if (!actor || actor.role_code !== "owner") {
      return jsonResponse({
        error: "Only an authenticated, active owner can manage staff accounts.",
      }, 403);
    }

    if (action === "list_staff") {
      const [profilesResult, invitationsResult] = await Promise.all([
        supabase
          .from("profiles")
          .select(
            "id, full_name, email, phone, role_code, assigned_station_id, is_active, account_status, created_at",
          )
          .order("created_at", { ascending: false }),
        supabase
          .from("staff_invitations")
          .select(
            "id, auth_user_id, email, full_name, role_code, assigned_station_id, invited_by, status, expires_at, accepted_at, created_at",
          )
          .order("created_at", { ascending: false })
          .limit(500),
      ]);
      if (profilesResult.error || invitationsResult.error) {
        return jsonResponse({ error: "Unable to load staff accounts." }, 500);
      }
      return jsonResponse({
        staff: profilesResult.data ?? [],
        invitations: invitationsResult.data ?? [],
      });
    }

    if (action === "invite_staff") {
      const fullName = String(body.full_name ?? "").trim();
      const email = String(body.email ?? "").trim().toLowerCase();
      const roleCode = String(body.role_code ?? "");
      const assignedStationId = body.assigned_station_id
        ? String(body.assigned_station_id)
        : null;
      if (
        fullName.length < 2 || !isValidEmail(email) ||
        !STAFF_ROLES.includes(roleCode as typeof STAFF_ROLES[number])
      ) {
        return jsonResponse({
          error: "Enter a staff name, valid email, and an allowed staff role.",
        }, 400);
      }

      const redirectTo = configuredInvitationRedirect();
      if (!redirectTo) {
        return jsonResponse({
          error:
            "Set STAFF_INVITE_REDIRECT_URL to the HTTPS /staff/accept-invite URL and add that exact URL to Supabase Auth's Redirect URLs.",
        }, 503);
      }

      const { data: existingOwner, error: ownerLookupError } = await supabase
        .from("profiles")
        .select("id")
        .eq("email", email)
        .eq("role_code", "owner")
        .maybeSingle();
      if (ownerLookupError) {
        return jsonResponse(
          { error: "Unable to verify the staff email." },
          500,
        );
      }
      if (existingOwner) {
        return jsonResponse({
          error: "An owner account cannot be invited as staff.",
        }, 409);
      }

      let authUserId: string;
      let createdByInvitation = true;
      const invitation = await supabase.auth.admin.inviteUserByEmail(email, {
        redirectTo,
        data: { full_name: fullName },
      });
      if (invitation.error || !invitation.data.user) {
        if (!invitation.error || !isExistingAuthUserError(invitation.error)) {
          return jsonResponse({ error: emailConfigurationError() }, 503);
        }

        const [priorInvitation, priorProfile] = await Promise.all([
          supabase
            .from("staff_invitations")
            .select("auth_user_id")
            .eq("email", email)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from("profiles")
            .select("id, role_code")
            .eq("email", email)
            .maybeSingle(),
        ]);
        if (priorInvitation.error || priorProfile.error) {
          return jsonResponse({
            error: "Unable to verify the existing account.",
          }, 500);
        }
        if (priorProfile.data?.role_code === "owner") {
          return jsonResponse({
            error: "An owner account cannot be invited as staff.",
          }, 409);
        }

        const existingAuthUserId = priorInvitation.data?.auth_user_id ??
          priorProfile.data?.id;
        if (existingAuthUserId) {
          const recovery = await supabase.auth.admin.generateLink({
            type: "recovery",
            email,
            options: { redirectTo },
          });
          if (!recovery.error && recovery.data.user) {
            if (recovery.data.user.id !== existingAuthUserId) {
              return jsonResponse({
                error:
                  "The existing account identity does not match the stored staff record.",
              }, 409);
            }
            const { error: emailError } = await supabase.auth
              .resetPasswordForEmail(email, { redirectTo });
            if (emailError) {
              return jsonResponse({ error: emailConfigurationError() }, 503);
            }
          } else {
            const resentSignup = await supabase.auth.resend({
              type: "signup",
              email,
              options: { emailRedirectTo: redirectTo },
            });
            if (resentSignup.error) {
              return jsonResponse({ error: emailConfigurationError() }, 503);
            }
          }
          authUserId = existingAuthUserId;
        } else {
          const recovery = await supabase.auth.admin.generateLink({
            type: "recovery",
            email,
            options: { redirectTo },
          });
          if (recovery.error || !recovery.data.user) {
            return jsonResponse({
              error:
                "This existing account cannot receive a setup link yet. Confirm its email in Supabase Auth and verify the custom SMTP settings, then retry.",
            }, 409);
          }
          const { error: emailError } = await supabase.auth
            .resetPasswordForEmail(email, { redirectTo });
          if (emailError) {
            return jsonResponse({ error: emailConfigurationError() }, 503);
          }
          authUserId = recovery.data.user.id;
        }
        createdByInvitation = false;
      } else {
        authUserId = invitation.data.user.id;
      }

      const { data: existingProfile, error: profileError } = await supabase
        .from("profiles")
        .select("role_code")
        .eq("id", authUserId)
        .maybeSingle();
      if (profileError) {
        if (createdByInvitation) {
          const cleanupError = await cleanupNewAuthUser(authUserId);
          if (cleanupError) {
            return jsonResponse({
              error: `Unable to verify the staff account.${cleanupError}`,
            }, 500);
          }
        }
        return jsonResponse(
          { error: "Unable to verify the staff account." },
          500,
        );
      }
      if (existingProfile?.role_code === "owner") {
        if (createdByInvitation) {
          const cleanupError = await cleanupNewAuthUser(authUserId);
          if (cleanupError) {
            return jsonResponse({
              error:
                `An owner account cannot be invited as staff.${cleanupError}`,
            }, 409);
          }
        }
        return jsonResponse({
          error: "An owner account cannot be invited as staff.",
        }, 409);
      }

      const { data: invitationId, error: recordError } = await supabase.rpc(
        "create_staff_invitation",
        {
          p_auth_user_id: authUserId,
          p_invited_by: actor.id,
          p_full_name: fullName,
          p_email: email,
          p_role_code: roleCode,
          p_assigned_station_id: assignedStationId,
          p_expires_at: new Date(Date.now() + INVITATION_TTL_MS).toISOString(),
        },
      );
      if (recordError || !invitationId) {
        if (createdByInvitation) {
          const cleanupError = await cleanupNewAuthUser(authUserId);
          if (cleanupError) {
            return jsonResponse({
              error: `${
                recordError?.message ?? "Could not record the staff invitation."
              }${cleanupError}`,
            }, 409);
          }
        }
        return jsonResponse({
          error: recordError?.message ??
            "Could not record the staff invitation.",
        }, 409);
      }
      return jsonResponse({ invitation_id: invitationId }, 201);
    }

    if (action === "accept_invitation") {
      const authSession = await getAuthenticatedUser(req);
      const invitedUser = authSession?.user;
      if (!invitedUser || !invitedUser.email) {
        return jsonResponse({
          error:
            "Open the staff invitation email and authenticate before completing setup.",
        }, 401);
      }
      if (!authSession.authenticationMethods.includes("otp")) {
        return jsonResponse({
          error:
            "Complete setup from the secure email invitation link, not a password sign-in.",
        }, 403);
      }
      if (!invitedUser.email_confirmed_at) {
        return jsonResponse({
          error:
            "Confirm your email using the secure invitation link before completing account setup.",
        }, 403);
      }

      const { data: pendingInvitation, error: invitationError } = await supabase
        .from("staff_invitations")
        .select("id, email, expires_at")
        .eq("auth_user_id", invitedUser.id)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (invitationError) {
        return jsonResponse(
          { error: "Unable to verify the staff invitation." },
          500,
        );
      }
      if (
        !pendingInvitation ||
        pendingInvitation.email.toLowerCase() !==
          invitedUser.email.toLowerCase()
      ) {
        return jsonResponse({
          error: "No pending invitation matches this authenticated email.",
        }, 403);
      }
      if (new Date(pendingInvitation.expires_at).getTime() <= Date.now()) {
        const { data: accepted, error: expirationError } = await supabase.rpc(
          "accept_staff_invitation",
          { p_auth_user_id: invitedUser.id },
        );
        if (expirationError || accepted !== true) {
          return jsonResponse({
            error:
              "This invitation has expired. Ask the owner to send a new invitation.",
          }, 410);
        }
      }

      const password = String(body.password ?? "");
      const confirmPassword = String(body.confirm_password ?? "");
      if (password.length < 12 || password !== confirmPassword) {
        return jsonResponse({
          error: "Choose a password of at least 12 characters and confirm it.",
        }, 400);
      }

      const { error: passwordError } = await supabase.auth.admin.updateUserById(
        invitedUser.id,
        { password },
      );
      if (passwordError) {
        return jsonResponse({
          error:
            "Unable to complete account setup. Choose a different password and retry.",
        }, 400);
      }

      const { data: accepted, error: acceptError } = await supabase.rpc(
        "accept_staff_invitation",
        { p_auth_user_id: invitedUser.id },
      );
      if (acceptError) {
        return jsonResponse({ error: acceptError.message }, 409);
      }
      if (!accepted) {
        return jsonResponse({
          error:
            "This invitation has expired. Ask the owner to send a new invitation.",
        }, 410);
      }
      return jsonResponse({ accepted: true });
    }

    if (action === "update_staff_account") {
      const staffId = String(body.staff_id ?? "");
      const roleCode = body.role_code === undefined
        ? null
        : String(body.role_code);
      const accountStatus = body.account_status === undefined
        ? null
        : String(body.account_status);
      if (!staffId) {
        return jsonResponse({ error: "A staff account ID is required." }, 400);
      }
      if (
        roleCode !== null &&
        !STAFF_ROLES.includes(roleCode as typeof STAFF_ROLES[number])
      ) {
        return jsonResponse({
          error: "The owner role cannot be assigned through staff management.",
        }, 400);
      }
      if (
        accountStatus !== null &&
        !ACCOUNT_STATUSES.includes(
          accountStatus as typeof ACCOUNT_STATUSES[number],
        )
      ) {
        return jsonResponse({ error: "Invalid staff account status." }, 400);
      }

      const { data, error } = await supabase.rpc("update_staff_account", {
        p_actor_id: actor.id,
        p_staff_id: staffId,
        p_role_code: roleCode,
        p_account_status: accountStatus,
      });
      if (error) return jsonResponse({ error: error.message }, 400);
      return jsonResponse({ profile: data });
    }

    if (action === "revoke_invitation") {
      const invitationId = String(body.invitation_id ?? "");
      if (!invitationId) {
        return jsonResponse({ error: "An invitation ID is required." }, 400);
      }
      const { error } = await supabase.rpc("revoke_staff_invitation", {
        p_actor_id: actor.id,
        p_invitation_id: invitationId,
      });
      if (error) return jsonResponse({ error: error.message }, 400);
      return jsonResponse({ revoked: true });
    }

    return jsonResponse({ error: "Unknown staff-management action." }, 400);
  } catch (error) {
    return jsonResponse({
      error: error instanceof Error ? error.message : "Staff management error.",
    }, 500);
  }
});
