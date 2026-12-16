-- First-owner bootstrap and invitation-only staff onboarding.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_account_status_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_account_status_check
      CHECK (account_status IN ('pending', 'active', 'suspended', 'deactivated'));
  END IF;
END;
$$;

UPDATE public.profiles
SET account_status = CASE WHEN is_active THEN 'active' ELSE 'deactivated' END;

-- Existing non-owner profiles were provisioned without invitation acceptance.
-- Preserve their records but require the owner to invite them before staff access.
UPDATE public.profiles
SET account_status = 'deactivated'
WHERE role_code <> 'owner';

CREATE TABLE IF NOT EXISTS public.owner_setup_state (
  singleton_key BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton_key = TRUE),
  owner_user_id UUID NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  completed_at TIMESTAMPTZ NULL
);

INSERT INTO public.owner_setup_state (singleton_key)
VALUES (TRUE)
ON CONFLICT (singleton_key) DO NOTHING;

UPDATE public.owner_setup_state state
SET owner_user_id = existing_owner.id,
    completed_at = existing_owner.created_at
FROM (
  SELECT id, created_at
  FROM public.profiles
  WHERE role_code = 'owner'
  ORDER BY created_at
  LIMIT 1
) existing_owner
WHERE state.singleton_key = TRUE
  AND state.owner_user_id IS NULL;

CREATE TABLE IF NOT EXISTS public.staff_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role_code TEXT NOT NULL
    CHECK (role_code IN ('manager', 'cashier', 'waiter', 'kitchen')),
  assigned_station_id UUID NULL REFERENCES public.kitchen_stations(id) ON DELETE SET NULL,
  invited_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')),
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_invitations_one_pending_per_email
  ON public.staff_invitations (lower(email))
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS staff_invitations_user_status
  ON public.staff_invitations (auth_user_id, status, created_at DESC);

CREATE OR REPLACE FUNCTION public.sync_profile_account_status()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.is_active := NEW.account_status = 'active';
  ELSIF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
    NEW.is_active := NEW.account_status = 'active';
  ELSIF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    NEW.account_status := CASE
      WHEN NEW.is_active THEN 'active'
      ELSE 'deactivated'
    END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_sync_account_status ON public.profiles;
CREATE TRIGGER profiles_sync_account_status
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_profile_account_status();

CREATE OR REPLACE FUNCTION public.current_staff_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role_code
  FROM public.profiles
  WHERE id = auth.uid()
    AND is_active = TRUE
    AND account_status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = TRUE
      AND account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_staff_role(allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = TRUE
      AND account_status = 'active'
      AND role_code = ANY(allowed_roles)
  );
$$;

ALTER TABLE public.owner_setup_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner reads staff invitations" ON public.staff_invitations;
CREATE POLICY "Owner reads staff invitations"
  ON public.staff_invitations FOR SELECT
  USING (public.has_staff_role(ARRAY['owner']));

DROP POLICY IF EXISTS "Owner manage staff profiles" ON public.profiles;
DROP POLICY IF EXISTS "Active staff append audit logs" ON public.audit_logs;

REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.owner_setup_state FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.staff_invitations
  FROM PUBLIC, anon, authenticated;
REVOKE INSERT ON public.audit_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_profile_account_status()
  FROM PUBLIC, anon, authenticated;

-- Keep the existing transactional RPC behavior behind caller-identity guards.
DO $$
BEGIN
  IF to_regprocedure('public.create_dinein_order(uuid,text,text,uuid,text,jsonb)')
       IS NOT NULL
     AND to_regprocedure('public.create_dinein_order_internal(uuid,text,text,uuid,text,jsonb)')
       IS NULL THEN
    ALTER FUNCTION public.create_dinein_order(UUID, TEXT, TEXT, UUID, TEXT, JSONB)
      RENAME TO create_dinein_order_internal;
  END IF;

  IF to_regprocedure('public.consolidate_and_finalize_bill(uuid,integer,text,uuid,text)')
       IS NOT NULL
     AND to_regprocedure('public.consolidate_and_finalize_bill_internal(uuid,integer,text,uuid,text)')
       IS NULL THEN
    ALTER FUNCTION public.consolidate_and_finalize_bill(UUID, INTEGER, TEXT, UUID, TEXT)
      RENAME TO consolidate_and_finalize_bill_internal;
  END IF;

  IF to_regprocedure(
       'public.record_payment_settlement(uuid,text,text,integer,text,text,text,boolean,uuid,text,jsonb)'
     ) IS NOT NULL
     AND to_regprocedure(
       'public.record_payment_settlement_internal(uuid,text,text,integer,text,text,text,boolean,uuid,text,jsonb)'
     ) IS NULL THEN
    ALTER FUNCTION public.record_payment_settlement(
      UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, BOOLEAN, UUID, TEXT, JSONB
    ) RENAME TO record_payment_settlement_internal;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.create_dinein_order_internal(UUID, TEXT, TEXT, UUID, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.consolidate_and_finalize_bill_internal(UUID, INTEGER, TEXT, UUID, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_payment_settlement_internal(
  UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, BOOLEAN, UUID, TEXT, JSONB
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_dinein_order(
  p_table_session_id UUID,
  p_idempotency_key TEXT,
  p_source TEXT DEFAULT 'customer_qr',
  p_placed_by_staff_id UUID DEFAULT NULL,
  p_special_instructions TEXT DEFAULT '',
  p_items JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' AND (
    auth.uid() IS NULL
    OR p_placed_by_staff_id IS DISTINCT FROM auth.uid()
    OR NOT public.has_staff_role(ARRAY['owner', 'manager', 'cashier', 'waiter'])
  ) THEN
    RAISE EXCEPTION 'Active staff authentication is required to place staff orders';
  END IF;
  RETURN public.create_dinein_order_internal(
    p_table_session_id, p_idempotency_key, p_source, p_placed_by_staff_id,
    p_special_instructions, p_items
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.consolidate_and_finalize_bill(
  p_table_session_id UUID,
  p_discount_paise INTEGER DEFAULT 0,
  p_discount_reason TEXT DEFAULT '',
  p_actor_id UUID DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' AND (
    auth.uid() IS NULL
    OR p_actor_id IS DISTINCT FROM auth.uid()
    OR NOT public.has_staff_role(ARRAY['owner', 'manager', 'cashier'])
  ) THEN
    RAISE EXCEPTION 'Active cashier or management authentication is required';
  END IF;
  RETURN public.consolidate_and_finalize_bill_internal(
    p_table_session_id, p_discount_paise, p_discount_reason, p_actor_id,
    p_idempotency_key
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_payment_settlement(
  p_bill_id UUID,
  p_channel TEXT,
  p_method TEXT,
  p_amount_paise INTEGER,
  p_gateway_name TEXT DEFAULT '',
  p_gateway_order_id TEXT DEFAULT NULL,
  p_gateway_payment_id TEXT DEFAULT NULL,
  p_signature_verified BOOLEAN DEFAULT FALSE,
  p_cashier_id UUID DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' AND (
    auth.uid() IS NULL
    OR p_channel <> 'counter'
    OR p_cashier_id IS DISTINCT FROM auth.uid()
    OR NOT public.has_staff_role(ARRAY['owner', 'manager', 'cashier'])
  ) THEN
    RAISE EXCEPTION 'Active cashier authentication is required for counter payments';
  END IF;
  RETURN public.record_payment_settlement_internal(
    p_bill_id, p_channel, p_method, p_amount_paise, p_gateway_name,
    p_gateway_order_id, p_gateway_payment_id, p_signature_verified,
    p_cashier_id, p_idempotency_key, p_metadata
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_dinein_order(UUID, TEXT, TEXT, UUID, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consolidate_and_finalize_bill(UUID, INTEGER, TEXT, UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_payment_settlement(
  UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, BOOLEAN, UUID, TEXT, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_dinein_order(UUID, TEXT, TEXT, UUID, TEXT, JSONB)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.consolidate_and_finalize_bill(UUID, INTEGER, TEXT, UUID, TEXT)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_payment_settlement(
  UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, BOOLEAN, UUID, TEXT, JSONB
) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_first_owner_setup(
  p_owner_id UUID,
  p_full_name TEXT,
  p_email TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_setup public.owner_setup_state;
BEGIN
  SELECT * INTO v_setup
  FROM public.owner_setup_state
  WHERE singleton_key = TRUE
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'First owner setup state is not initialized';
  END IF;
  IF v_setup.completed_at IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.profiles WHERE role_code = 'owner') THEN
    RAISE EXCEPTION 'First owner setup has already been completed';
  END IF;
  IF length(trim(p_full_name)) < 2 OR position('@' IN p_email) < 2 THEN
    RAISE EXCEPTION 'Owner name and email are required';
  END IF;

  INSERT INTO public.profiles (
    id, full_name, email, role_code, is_active, account_status
  )
  VALUES (
    p_owner_id, trim(p_full_name), lower(trim(p_email)), 'owner', TRUE, 'active'
  );

  UPDATE public.owner_setup_state
  SET owner_user_id = p_owner_id, completed_at = now()
  WHERE singleton_key = TRUE;

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, after_state
  )
  VALUES (
    p_owner_id,
    'owner',
    'owner.first_setup.completed',
    'profiles',
    p_owner_id::TEXT,
    jsonb_build_object('full_name', trim(p_full_name), 'email', lower(trim(p_email)))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_staff_invitation(
  p_auth_user_id UUID,
  p_invited_by UUID,
  p_full_name TEXT,
  p_email TEXT,
  p_role_code TEXT,
  p_assigned_station_id UUID,
  p_expires_at TIMESTAMPTZ
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invitation_id UUID;
  v_profile_id UUID;
  v_existing_profile BOOLEAN;
  v_old_invitation RECORD;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_invited_by
      AND role_code = 'owner'
      AND is_active = TRUE
      AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only the active owner can invite staff';
  END IF;
  IF p_role_code NOT IN ('manager', 'cashier', 'waiter', 'kitchen') THEN
    RAISE EXCEPTION 'Staff invitations cannot assign the owner role';
  END IF;
  IF p_expires_at <= now() OR p_expires_at > now() + INTERVAL '1 hour 5 minutes' THEN
    RAISE EXCEPTION 'Invitation expiration must be within one hour';
  END IF;
  IF length(trim(p_full_name)) < 2 OR position('@' IN p_email) < 2 THEN
    RAISE EXCEPTION 'Staff name and email are required';
  END IF;
  IF p_assigned_station_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.kitchen_stations
    WHERE id = p_assigned_station_id AND is_active = TRUE
  ) THEN
    RAISE EXCEPTION 'Kitchen station is unavailable';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_auth_user_id AND role_code = 'owner'
  ) THEN
    RAISE EXCEPTION 'An owner account cannot be changed into a staff invitation';
  END IF;

  FOR v_old_invitation IN
    UPDATE public.staff_invitations
    SET status = 'revoked', updated_at = now()
    WHERE lower(email) = lower(trim(p_email))
      AND status = 'pending'
    RETURNING id, auth_user_id
  LOOP
    UPDATE public.profiles
    SET account_status = 'deactivated', updated_at = now()
    WHERE id = v_old_invitation.auth_user_id
      AND account_status = 'pending';
    INSERT INTO public.audit_logs (
      actor_id, actor_role, action, entity_type, entity_id, after_state
    )
    VALUES (
      p_invited_by, 'owner', 'staff.invitation.superseded',
      'staff_invitations', v_old_invitation.id::TEXT,
      jsonb_build_object('status', 'revoked')
    );
  END LOOP;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_auth_user_id
  ) INTO v_existing_profile;

  INSERT INTO public.profiles AS current_profile (
    id, full_name, email, role_code, assigned_station_id, is_active, account_status
  )
  VALUES (
    p_auth_user_id, trim(p_full_name), lower(trim(p_email)), p_role_code,
    p_assigned_station_id, FALSE, 'pending'
  )
  ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      email = EXCLUDED.email,
      role_code = EXCLUDED.role_code,
      assigned_station_id = EXCLUDED.assigned_station_id,
      is_active = FALSE,
      account_status = 'pending',
      updated_at = now()
  WHERE current_profile.role_code <> 'owner'
  RETURNING id INTO v_profile_id;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Could not create a pending staff profile';
  END IF;

  INSERT INTO public.staff_invitations (
    auth_user_id, email, full_name, role_code, assigned_station_id,
    invited_by, expires_at
  )
  VALUES (
    p_auth_user_id, lower(trim(p_email)), trim(p_full_name), p_role_code,
    p_assigned_station_id, p_invited_by, p_expires_at
  )
  RETURNING id INTO v_invitation_id;

  IF NOT v_existing_profile THEN
    INSERT INTO public.audit_logs (
      actor_id, actor_role, action, entity_type, entity_id, after_state
    )
    VALUES (
      p_invited_by, 'owner', 'staff.account.created', 'profiles',
      p_auth_user_id::TEXT,
      jsonb_build_object('email', lower(trim(p_email)), 'role_code', p_role_code)
    );
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, after_state
  )
  VALUES (
    p_invited_by, 'owner', 'staff.invited', 'staff_invitations',
    v_invitation_id::TEXT,
    jsonb_build_object(
      'auth_user_id', p_auth_user_id,
      'email', lower(trim(p_email)),
      'role_code', p_role_code,
      'expires_at', p_expires_at
    )
  );

  RETURN v_invitation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_staff_invitation(p_auth_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invitation public.staff_invitations;
BEGIN
  SELECT * INTO v_invitation
  FROM public.staff_invitations
  WHERE auth_user_id = p_auth_user_id
    AND status = 'pending'
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No pending staff invitation was found';
  END IF;

  IF v_invitation.expires_at <= now() THEN
    UPDATE public.staff_invitations
    SET status = 'expired', updated_at = now()
    WHERE id = v_invitation.id;
    UPDATE public.profiles
    SET account_status = 'deactivated', updated_at = now()
    WHERE id = p_auth_user_id AND account_status = 'pending';
    INSERT INTO public.audit_logs (
      actor_id, actor_role, action, entity_type, entity_id, after_state
    )
    VALUES (
      p_auth_user_id, v_invitation.role_code, 'staff.invitation.expired',
      'staff_invitations', v_invitation.id::TEXT,
      jsonb_build_object('email', v_invitation.email)
    );
    RETURN FALSE;
  END IF;

  UPDATE public.profiles
  SET account_status = 'active', updated_at = now()
  WHERE id = p_auth_user_id
    AND lower(email) = lower(v_invitation.email)
    AND role_code = v_invitation.role_code
    AND account_status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending staff profile does not match the invitation';
  END IF;

  UPDATE public.staff_invitations
  SET status = 'accepted', accepted_at = now(), updated_at = now()
  WHERE id = v_invitation.id;

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, after_state
  )
  VALUES (
    p_auth_user_id, v_invitation.role_code, 'staff.invitation.accepted',
    'staff_invitations', v_invitation.id::TEXT,
    jsonb_build_object('email', v_invitation.email, 'role_code', v_invitation.role_code)
  );

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_staff_account(
  p_actor_id UUID,
  p_staff_id UUID,
  p_role_code TEXT,
  p_account_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before public.profiles;
  v_after public.profiles;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_actor_id
      AND role_code = 'owner'
      AND is_active = TRUE
      AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only the active owner can manage staff accounts';
  END IF;
  IF p_role_code IS NOT NULL
     AND p_role_code NOT IN ('manager', 'cashier', 'waiter', 'kitchen') THEN
    RAISE EXCEPTION 'The owner role cannot be assigned through staff management';
  END IF;
  IF p_account_status IS NOT NULL
     AND p_account_status NOT IN ('active', 'suspended', 'deactivated') THEN
    RAISE EXCEPTION 'Invalid staff account status';
  END IF;
  IF p_staff_id = p_actor_id THEN
    RAISE EXCEPTION 'The owner cannot change their own account status or role';
  END IF;

  SELECT * INTO v_before
  FROM public.profiles
  WHERE id = p_staff_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff account not found or protected';
  END IF;
  IF v_before.role_code = 'owner' THEN
    RAISE EXCEPTION 'Staff account not found or protected';
  END IF;
  IF v_before.account_status = 'pending' THEN
    RAISE EXCEPTION 'Pending invitations must be accepted or revoked first';
  END IF;
  IF p_role_code IS NULL AND p_account_status IS NULL THEN
    RAISE EXCEPTION 'No staff account changes were requested';
  END IF;
  IF p_account_status = 'active' AND NOT EXISTS (
    SELECT 1 FROM public.staff_invitations
    WHERE auth_user_id = p_staff_id AND status = 'accepted'
  ) THEN
    RAISE EXCEPTION 'Staff must accept an invitation before activation';
  END IF;

  UPDATE public.profiles
  SET role_code = COALESCE(p_role_code, role_code),
      account_status = COALESCE(p_account_status, account_status),
      is_active = COALESCE(p_account_status, account_status) = 'active',
      updated_at = now()
  WHERE id = p_staff_id
  RETURNING * INTO v_after;

  IF v_before.role_code IS DISTINCT FROM v_after.role_code THEN
    INSERT INTO public.audit_logs (
      actor_id, actor_role, action, entity_type, entity_id, before_state, after_state
    )
    VALUES (
      p_actor_id, 'owner', 'staff.role.changed', 'profiles', p_staff_id::TEXT,
      jsonb_build_object('role_code', v_before.role_code),
      jsonb_build_object('role_code', v_after.role_code)
    );
  END IF;
  IF v_before.account_status IS DISTINCT FROM v_after.account_status THEN
    INSERT INTO public.audit_logs (
      actor_id, actor_role, action, entity_type, entity_id, before_state, after_state
    )
    VALUES (
      p_actor_id, 'owner',
      CASE v_after.account_status
        WHEN 'active' THEN 'staff.activated'
        WHEN 'suspended' THEN 'staff.suspended'
        ELSE 'staff.deactivated'
      END,
      'profiles', p_staff_id::TEXT,
      jsonb_build_object('account_status', v_before.account_status),
      jsonb_build_object('account_status', v_after.account_status)
    );
  END IF;

  RETURN to_jsonb(v_after);
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_staff_invitation(
  p_actor_id UUID,
  p_invitation_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invitation public.staff_invitations;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_actor_id
      AND role_code = 'owner'
      AND is_active = TRUE
      AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only the active owner can revoke staff invitations';
  END IF;

  SELECT * INTO v_invitation
  FROM public.staff_invitations
  WHERE id = p_invitation_id AND status = 'pending'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending staff invitation not found';
  END IF;

  UPDATE public.staff_invitations
  SET status = 'revoked', updated_at = now()
  WHERE id = p_invitation_id;
  UPDATE public.profiles
  SET account_status = 'deactivated', updated_at = now()
  WHERE id = v_invitation.auth_user_id AND account_status = 'pending';

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, before_state, after_state
  )
  VALUES (
    p_actor_id, 'owner', 'staff.invitation.revoked', 'staff_invitations',
    p_invitation_id::TEXT,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'revoked')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_first_owner_setup(UUID, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_staff_invitation(UUID, UUID, TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_staff_invitation(UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_staff_account(UUID, UUID, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revoke_staff_invitation(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.complete_first_owner_setup(UUID, TEXT, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.create_staff_invitation(UUID, UUID, TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.accept_staff_invitation(UUID)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.update_staff_account(UUID, UUID, TEXT, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.revoke_staff_invitation(UUID, UUID)
  TO service_role;
