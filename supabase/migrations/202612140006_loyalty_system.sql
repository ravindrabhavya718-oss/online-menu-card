-- Digital loyalty system for RK RESTAURANT – Since 1971

ALTER TABLE public.table_sessions
  ADD COLUMN IF NOT EXISTS customer_user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS customer_user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.loyalty_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key BOOLEAN NOT NULL UNIQUE DEFAULT TRUE CHECK (singleton_key = TRUE),
  stamps_required INTEGER NOT NULL DEFAULT 6 CHECK (stamps_required >= 2),
  discount_type TEXT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  minimum_bill_paise INTEGER NOT NULL DEFAULT 0 CHECK (minimum_bill_paise >= 0),
  maximum_discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (maximum_discount_paise >= 0),
  validity_days INTEGER NOT NULL DEFAULT 30 CHECK (validity_days >= 1),
  eligible_category_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  eligible_menu_item_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  applies_to_next_bill BOOLEAN NOT NULL DEFAULT TRUE,
  can_combine_discounts BOOLEAN NOT NULL DEFAULT FALSE,
  is_configured BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.loyalty_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  masked_phone TEXT NOT NULL DEFAULT '',
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.loyalty_accounts
  ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.loyalty_cycles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loyalty_account_id UUID NOT NULL REFERENCES public.loyalty_accounts(id) ON DELETE CASCADE,
  cycle_number INTEGER NOT NULL CHECK (cycle_number >= 1),
  stamp_count INTEGER NOT NULL DEFAULT 0 CHECK (stamp_count >= 0),
  status TEXT NOT NULL DEFAULT 'STARTED'
    CHECK (status IN ('STARTED', 'IN_PROGRESS', 'REWARD_UNLOCKED', 'REDEEMED')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  unlocked_at TIMESTAMPTZ NULL,
  redeemed_at TIMESTAMPTZ NULL,
  UNIQUE(loyalty_account_id, cycle_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_loyalty_cycle
  ON public.loyalty_cycles (loyalty_account_id)
  WHERE status IN ('STARTED', 'IN_PROGRESS', 'REWARD_UNLOCKED');

CREATE TABLE IF NOT EXISTS public.loyalty_stamps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loyalty_account_id UUID NOT NULL REFERENCES public.loyalty_accounts(id) ON DELETE CASCADE,
  cycle_id UUID NOT NULL REFERENCES public.loyalty_cycles(id) ON DELETE RESTRICT,
  table_session_id UUID NOT NULL REFERENCES public.table_sessions(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  bill_id UUID NOT NULL REFERENCES public.bills(id) ON DELETE RESTRICT,
  awarded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(table_session_id)
);

CREATE TABLE IF NOT EXISTS public.loyalty_rewards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loyalty_account_id UUID NOT NULL REFERENCES public.loyalty_accounts(id) ON DELETE CASCADE,
  cycle_id UUID NOT NULL UNIQUE REFERENCES public.loyalty_cycles(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'UNLOCKED'
    CHECK (status IN ('UNLOCKED', 'REDEEMED', 'EXPIRED', 'CANCELLED')),
  discount_type TEXT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  maximum_discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (maximum_discount_paise >= 0),
  minimum_bill_paise INTEGER NOT NULL DEFAULT 0 CHECK (minimum_bill_paise >= 0),
  expires_at TIMESTAMPTZ NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  redeemed_at TIMESTAMPTZ NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_redemption_per_reward
  ON public.loyalty_rewards (id)
  WHERE status = 'REDEEMED';

CREATE TABLE IF NOT EXISTS public.loyalty_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reward_id UUID NOT NULL UNIQUE REFERENCES public.loyalty_rewards(id) ON DELETE RESTRICT,
  loyalty_account_id UUID NOT NULL REFERENCES public.loyalty_accounts(id) ON DELETE CASCADE,
  bill_id UUID NOT NULL REFERENCES public.bills(id) ON DELETE RESTRICT,
  cashier_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  discount_paise INTEGER NOT NULL CHECK (discount_paise >= 0),
  idempotency_key TEXT NOT NULL UNIQUE,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.loyalty_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loyalty_account_id UUID NOT NULL REFERENCES public.loyalty_accounts(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('ADD_STAMP', 'REMOVE_STAMP', 'SUSPEND', 'UNSUSPEND')),
  reason TEXT NOT NULL,
  stamp_count_before INTEGER NOT NULL DEFAULT 0,
  stamp_count_after INTEGER NOT NULL DEFAULT 0,
  before_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  after_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.loyalty_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loyalty_account_id UUID NOT NULL REFERENCES public.loyalty_accounts(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.loyalty_settings (singleton_key)
VALUES (TRUE)
ON CONFLICT (singleton_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.loyalty_discount_for_bill(
  p_reward_id UUID,
  p_bill_grand_total_paise INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reward public.loyalty_rewards;
  v_discount INTEGER;
BEGIN
  SELECT * INTO v_reward FROM public.loyalty_rewards WHERE id = p_reward_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reward not found'; END IF;
  IF v_reward.status <> 'UNLOCKED' THEN RAISE EXCEPTION 'Reward is not available'; END IF;
  IF v_reward.expires_at IS NOT NULL AND v_reward.expires_at < now() THEN RAISE EXCEPTION 'Reward has expired'; END IF;
  IF p_bill_grand_total_paise < v_reward.minimum_bill_paise THEN RAISE EXCEPTION 'Bill does not meet the minimum reward amount'; END IF;

  IF v_reward.discount_type = 'percentage' THEN
    v_discount := ROUND(p_bill_grand_total_paise * v_reward.discount_value / 100.0);
  ELSE
    v_discount := v_reward.discount_value;
  END IF;
  IF v_reward.maximum_discount_paise > 0 THEN
    v_discount := LEAST(v_discount, v_reward.maximum_discount_paise);
  END IF;
  RETURN LEAST(GREATEST(v_discount, 0), p_bill_grand_total_paise);
END;
$$;

ALTER TABLE public.loyalty_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_stamps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_notifications ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND policyname IN (
        'Customer reads own loyalty account',
        'Customer reads own cycles',
        'Customer reads own stamps',
        'Customer reads own rewards',
        'Customer reads own redemptions',
        'Customer reads own notifications',
        'Staff reads loyalty settings',
        'Owner and manager manage loyalty settings',
        'Staff reads loyalty accounts',
        'Staff reads loyalty cycles',
        'Staff reads loyalty stamps',
        'Staff reads loyalty rewards',
        'Staff reads loyalty redemptions',
        'Staff reads loyalty adjustments'
      )
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON %I.%I',
      r.policyname,
      r.schemaname,
      r.tablename
    );
  END LOOP;
END;
$$;

CREATE POLICY "Customer reads own loyalty account"
  ON public.loyalty_accounts FOR SELECT
  USING (customer_user_id = auth.uid());

CREATE POLICY "Customer reads own cycles"
  ON public.loyalty_cycles FOR SELECT
  USING (loyalty_account_id IN (
    SELECT id FROM public.loyalty_accounts WHERE customer_user_id = auth.uid()
  ));

CREATE POLICY "Customer reads own stamps"
  ON public.loyalty_stamps FOR SELECT
  USING (loyalty_account_id IN (
    SELECT id FROM public.loyalty_accounts WHERE customer_user_id = auth.uid()
  ));

CREATE POLICY "Customer reads own rewards"
  ON public.loyalty_rewards FOR SELECT
  USING (loyalty_account_id IN (
    SELECT id FROM public.loyalty_accounts WHERE customer_user_id = auth.uid()
  ));

CREATE POLICY "Customer reads own redemptions"
  ON public.loyalty_redemptions FOR SELECT
  USING (loyalty_account_id IN (
    SELECT id FROM public.loyalty_accounts WHERE customer_user_id = auth.uid()
  ));

CREATE POLICY "Customer reads own notifications"
  ON public.loyalty_notifications FOR SELECT
  USING (loyalty_account_id IN (
    SELECT id FROM public.loyalty_accounts WHERE customer_user_id = auth.uid()
  ));

CREATE POLICY "Staff reads loyalty settings"
  ON public.loyalty_settings FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Owner and manager manage loyalty settings"
  ON public.loyalty_settings FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Staff reads loyalty accounts"
  ON public.loyalty_accounts FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Staff reads loyalty cycles"
  ON public.loyalty_cycles FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Staff reads loyalty stamps"
  ON public.loyalty_stamps FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Staff reads loyalty rewards"
  ON public.loyalty_rewards FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Staff reads loyalty redemptions"
  ON public.loyalty_redemptions FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Staff reads loyalty adjustments"
  ON public.loyalty_adjustments FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE OR REPLACE FUNCTION public.award_loyalty_stamp(
  p_table_session_id UUID,
  p_order_id UUID,
  p_bill_id UUID,
  p_customer_user_id UUID,
  p_actor_id UUID,
  p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.loyalty_settings;
  v_session public.table_sessions;
  v_order public.orders;
  v_bill public.bills;
  v_account public.loyalty_accounts;
  v_cycle public.loyalty_cycles;
  v_existing UUID;
  v_stamp_count INTEGER;
  v_cycle_number INTEGER;
  v_reward_id UUID;
  v_customer_meta JSONB;
  v_customer_phone TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_actor_id
      AND is_active = TRUE
      AND role_code IN ('owner', 'manager', 'waiter', 'cashier')
  ) THEN
    RAISE EXCEPTION 'Actor is not authorized to award loyalty stamps';
  END IF;
  SELECT * INTO v_settings FROM public.loyalty_settings WHERE singleton_key = TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Loyalty settings are not available'; END IF;

  SELECT * INTO v_session FROM public.table_sessions WHERE id = p_table_session_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Table session not found'; END IF;
  IF v_session.customer_user_id IS NULL OR v_session.customer_user_id <> p_customer_user_id THEN
    RAISE EXCEPTION 'Customer is not bound to this table session';
  END IF;

  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND table_session_id = p_table_session_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Eligible order not found'; END IF;
  IF v_order.status NOT IN ('SERVED', 'COMPLETED') THEN RAISE EXCEPTION 'Order must be served or completed'; END IF;

  SELECT * INTO v_bill FROM public.bills
  WHERE id = p_bill_id AND table_session_id = p_table_session_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Eligible bill not found'; END IF;
  IF v_bill.status = 'cancelled' THEN RAISE EXCEPTION 'Cancelled bills are not eligible'; END IF;
  IF v_bill.grand_total_paise < v_settings.minimum_bill_paise THEN RAISE EXCEPTION 'Bill does not meet the loyalty minimum'; END IF;

  SELECT id INTO v_existing FROM public.loyalty_stamps
  WHERE idempotency_key = p_idempotency_key;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('already_processed', true, 'stamp_id', v_existing);
  END IF;

  SELECT id INTO v_existing FROM public.loyalty_stamps
  WHERE table_session_id = p_table_session_id;
  IF v_existing IS NOT NULL THEN RAISE EXCEPTION 'This table session has already earned a loyalty stamp'; END IF;

  SELECT * INTO v_account FROM public.loyalty_accounts
  WHERE customer_user_id = p_customer_user_id;
  IF NOT FOUND THEN
    SELECT COALESCE(raw_user_meta_data, '{}'::jsonb), COALESCE(phone, '')
    INTO v_customer_meta, v_customer_phone
    FROM auth.users WHERE id = p_customer_user_id;
    INSERT INTO public.loyalty_accounts (
      customer_user_id,
      customer_name,
      phone,
      masked_phone
    )
    VALUES (
      p_customer_user_id,
      COALESCE(v_customer_meta->>'full_name', v_customer_meta->>'name', 'Customer'),
      v_customer_phone,
      CASE
        WHEN v_customer_phone = '' THEN ''
        ELSE '••••••' || RIGHT(v_customer_phone, 4)
      END
    )
    RETURNING * INTO v_account;
  END IF;
  IF v_account.is_suspended THEN RAISE EXCEPTION 'Customer loyalty participation is suspended'; END IF;

  SELECT * INTO v_cycle FROM public.loyalty_cycles
  WHERE loyalty_account_id = v_account.id
    AND status IN ('STARTED', 'IN_PROGRESS', 'REWARD_UNLOCKED')
  ORDER BY cycle_number DESC LIMIT 1;

  IF NOT FOUND OR v_cycle.status = 'REWARD_UNLOCKED' THEN
    SELECT COALESCE(MAX(cycle_number), 0) + 1 INTO v_cycle_number
    FROM public.loyalty_cycles WHERE loyalty_account_id = v_account.id;
    INSERT INTO public.loyalty_cycles (loyalty_account_id, cycle_number, stamp_count, status)
    VALUES (v_account.id, v_cycle_number, 0, 'STARTED')
    RETURNING * INTO v_cycle;
  END IF;

  INSERT INTO public.loyalty_stamps (
    loyalty_account_id, cycle_id, table_session_id, order_id, bill_id, awarded_by, idempotency_key
  )
  VALUES (
    v_account.id, v_cycle.id, p_table_session_id, p_order_id, p_bill_id, p_actor_id, p_idempotency_key
  );

  v_stamp_count := v_cycle.stamp_count + 1;
  UPDATE public.loyalty_cycles
  SET stamp_count = v_stamp_count,
      status = CASE
        WHEN v_stamp_count >= v_settings.stamps_required THEN 'REWARD_UNLOCKED'
        WHEN v_stamp_count >= 1 THEN 'IN_PROGRESS'
        ELSE 'STARTED'
      END,
      unlocked_at = CASE WHEN v_stamp_count >= v_settings.stamps_required THEN now() ELSE unlocked_at END
  WHERE id = v_cycle.id;

  IF v_stamp_count >= v_settings.stamps_required THEN
    INSERT INTO public.loyalty_rewards (
      loyalty_account_id, cycle_id, discount_type, discount_value,
      maximum_discount_paise, minimum_bill_paise, expires_at
    )
    SELECT
      v_account.id, v_cycle.id,
      CASE WHEN v_settings.is_configured THEN v_settings.discount_type ELSE NULL END,
      CASE WHEN v_settings.is_configured THEN v_settings.discount_value ELSE 0 END,
      CASE WHEN v_settings.is_configured THEN v_settings.maximum_discount_paise ELSE 0 END,
      CASE WHEN v_settings.is_configured THEN v_settings.minimum_bill_paise ELSE 0 END,
      CASE WHEN v_settings.is_configured AND v_settings.validity_days > 0
           THEN now() + make_interval(days => v_settings.validity_days)
           ELSE NULL END
    ON CONFLICT (cycle_id) DO NOTHING
    RETURNING id INTO v_reward_id;

    INSERT INTO public.loyalty_notifications (
      loyalty_account_id, notification_type, title, message
    )
    VALUES (
      v_account.id,
      'REWARD_UNLOCKED',
      'Reward unlocked',
      CASE WHEN v_settings.is_configured
           THEN 'Your discount reward is now available.'
           ELSE 'Reward configuration pending.' END
    );
  ELSE
    INSERT INTO public.loyalty_notifications (
      loyalty_account_id, notification_type, title, message
    )
    VALUES (
      v_account.id,
      CASE WHEN v_stamp_count = 3 THEN 'THREE_STAMPS'
           WHEN v_stamp_count = 5 THEN 'FIVE_STAMPS'
           ELSE 'STAMP_AWARDED' END,
      'Digital stamp awarded',
      v_stamp_count::text || ' of ' || v_settings.stamps_required::text || ' visits completed.'
    );
  END IF;

  RETURN jsonb_build_object(
    'stamp_id', (SELECT id FROM public.loyalty_stamps WHERE idempotency_key = p_idempotency_key),
    'stamp_count', v_stamp_count,
    'reward_id', v_reward_id,
    'already_processed', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.redeem_loyalty_reward(
  p_reward_id UUID,
  p_customer_user_id UUID,
  p_bill_id UUID,
  p_cashier_id UUID,
  p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.loyalty_settings;
  v_reward public.loyalty_rewards;
  v_account public.loyalty_accounts;
  v_bill public.bills;
  v_discount INTEGER;
  v_existing UUID;
  v_new_cycle public.loyalty_cycles;
  v_cycle_number INTEGER;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_cashier_id
      AND is_active = TRUE
      AND role_code IN ('owner', 'manager', 'cashier')
  ) THEN
    RAISE EXCEPTION 'Actor is not authorized to redeem loyalty rewards';
  END IF;
  SELECT id INTO v_existing FROM public.loyalty_redemptions WHERE idempotency_key = p_idempotency_key;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('already_processed', true, 'redemption_id', v_existing);
  END IF;

  SELECT * INTO v_settings FROM public.loyalty_settings WHERE singleton_key = TRUE;
  IF NOT FOUND OR NOT v_settings.is_configured THEN RAISE EXCEPTION 'Reward configuration pending'; END IF;

  SELECT r.* INTO v_reward
  FROM public.loyalty_rewards r
  WHERE r.id = p_reward_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reward not found'; END IF;
  SELECT * INTO v_account
  FROM public.loyalty_accounts
  WHERE id = v_reward.loyalty_account_id;
  IF v_account.customer_user_id <> p_customer_user_id THEN RAISE EXCEPTION 'Reward does not belong to this customer'; END IF;
  IF v_account.is_suspended THEN RAISE EXCEPTION 'Customer loyalty participation is suspended'; END IF;
  IF v_reward.status <> 'UNLOCKED' THEN RAISE EXCEPTION 'Reward is not available'; END IF;
  IF v_reward.expires_at IS NOT NULL AND v_reward.expires_at < now() THEN
    UPDATE public.loyalty_rewards SET status = 'EXPIRED' WHERE id = p_reward_id;
    RAISE EXCEPTION 'Reward has expired';
  END IF;

  SELECT * INTO v_bill FROM public.bills WHERE id = p_bill_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bill not found'; END IF;
  IF v_bill.status = 'cancelled' THEN RAISE EXCEPTION 'Cancelled bills are not eligible'; END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.table_sessions ts
    WHERE ts.id = v_bill.table_session_id
      AND ts.customer_user_id = p_customer_user_id
  ) THEN
    RAISE EXCEPTION 'Bill is not linked to this customer';
  END IF;

  v_discount := public.loyalty_discount_for_bill(p_reward_id, v_bill.grand_total_paise);
  IF v_discount <= 0 THEN RAISE EXCEPTION 'Reward discount is zero'; END IF;

  INSERT INTO public.loyalty_redemptions (
    reward_id, loyalty_account_id, bill_id, cashier_id, discount_paise, idempotency_key
  )
  VALUES (
    p_reward_id, v_reward.loyalty_account_id, p_bill_id, p_cashier_id, v_discount, p_idempotency_key
  );

  UPDATE public.loyalty_rewards
  SET status = 'REDEEMED', redeemed_at = now()
  WHERE id = p_reward_id;

  UPDATE public.loyalty_cycles
  SET status = 'REDEEMED', redeemed_at = now()
  WHERE id = v_reward.cycle_id;

  SELECT COALESCE(MAX(cycle_number), 0) + 1 INTO v_cycle_number
  FROM public.loyalty_cycles WHERE loyalty_account_id = v_reward.loyalty_account_id;
  INSERT INTO public.loyalty_cycles (loyalty_account_id, cycle_number, stamp_count, status)
  VALUES (v_reward.loyalty_account_id, v_cycle_number, 0, 'STARTED')
  RETURNING * INTO v_new_cycle;

  INSERT INTO public.loyalty_notifications (
    loyalty_account_id, notification_type, title, message
  )
  VALUES (
    v_reward.loyalty_account_id,
    'REWARD_REDEEMED',
    'Reward redeemed',
    'Your loyalty discount was redeemed successfully.'
  );

  RETURN jsonb_build_object(
    'discount_paise', v_discount,
    'new_cycle_id', v_new_cycle.id,
    'already_processed', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.loyalty_discount_for_bill(UUID, INTEGER)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.award_loyalty_stamp(UUID, UUID, UUID, UUID, UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.redeem_loyalty_reward(UUID, UUID, UUID, UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.loyalty_discount_for_bill(UUID, INTEGER)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.award_loyalty_stamp(UUID, UUID, UUID, UUID, UUID, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.redeem_loyalty_reward(UUID, UUID, UUID, UUID, TEXT)
  TO service_role;
