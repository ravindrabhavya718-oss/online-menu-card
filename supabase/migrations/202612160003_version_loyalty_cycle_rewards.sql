BEGIN;

ALTER TABLE public.loyalty_settings
  ADD COLUMN IF NOT EXISTS new_cycle_program_version SMALLINT NOT NULL DEFAULT 1
    CHECK (new_cycle_program_version IN (1, 2)),
  ADD COLUMN IF NOT EXISTS new_cycle_reward_schedule JSONB NOT NULL
    DEFAULT '{"version":1,"stamps_required":6,"rewards":[{"visit":6,"kind":"discount","discount_type":"percentage","discount_value":50,"maximum_discount_paise":0}]}'::jsonb;

ALTER TABLE public.loyalty_cycles
  ADD COLUMN IF NOT EXISTS program_version SMALLINT NOT NULL DEFAULT 1
    CHECK (program_version IN (1, 2)),
  ADD COLUMN IF NOT EXISTS stamps_required_snapshot INTEGER NOT NULL DEFAULT 6
    CHECK (stamps_required_snapshot >= 2),
  ADD COLUMN IF NOT EXISTS reward_schedule_snapshot JSONB NOT NULL
    DEFAULT '{"version":1,"stamps_required":6,"rewards":[{"visit":6,"kind":"discount","discount_type":"percentage","discount_value":50,"maximum_discount_paise":0}]}'::jsonb;

ALTER TABLE public.loyalty_rewards
  ADD COLUMN IF NOT EXISTS reward_type TEXT NOT NULL DEFAULT 'discount'
    CHECK (reward_type IN ('discount', 'free_item')),
  ADD COLUMN IF NOT EXISTS milestone_visit INTEGER,
  ADD COLUMN IF NOT EXISTS free_menu_item_id UUID NULL
    REFERENCES public.menu_items(id) ON DELETE RESTRICT;

ALTER TABLE public.loyalty_redemptions
  ADD COLUMN IF NOT EXISTS reward_type TEXT NOT NULL DEFAULT 'discount'
    CHECK (reward_type IN ('discount', 'free_item')),
  ADD COLUMN IF NOT EXISTS free_menu_item_id UUID NULL
    REFERENCES public.menu_items(id) ON DELETE RESTRICT;

ALTER TABLE public.bills
  ADD COLUMN IF NOT EXISTS loyalty_reward_label TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS loyalty_reward_order_item_id UUID NULL
    REFERENCES public.order_items(id) ON DELETE RESTRICT;

UPDATE public.loyalty_rewards AS reward
SET milestone_visit = cycle.stamps_required_snapshot
FROM public.loyalty_cycles AS cycle
WHERE cycle.id = reward.cycle_id
  AND reward.milestone_visit IS NULL;

UPDATE public.loyalty_cycles AS cycle
SET reward_schedule_snapshot = cycle.reward_schedule_snapshot ||
  jsonb_build_object(
    'minimum_bill_paise', settings.minimum_bill_paise,
    'validity_days', settings.validity_days
  )
FROM public.loyalty_settings AS settings
WHERE settings.singleton_key = TRUE;

ALTER TABLE public.loyalty_rewards
  ALTER COLUMN milestone_visit SET NOT NULL;

ALTER TABLE public.loyalty_rewards
  DROP CONSTRAINT IF EXISTS loyalty_rewards_cycle_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_loyalty_rewards_cycle_milestone
  ON public.loyalty_rewards (cycle_id, milestone_visit);

DROP POLICY IF EXISTS "Owner and manager manage loyalty settings"
  ON public.loyalty_settings;
CREATE POLICY "Owner manages loyalty settings"
  ON public.loyalty_settings FOR ALL
  USING (public.has_staff_role(ARRAY['owner']))
  WITH CHECK (public.has_staff_role(ARRAY['owner']));

CREATE OR REPLACE FUNCTION public.start_loyalty_cycle(
  p_loyalty_account_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account public.loyalty_accounts;
  v_settings public.loyalty_settings;
  v_cycle public.loyalty_cycles;
  v_cycle_number INTEGER;
  v_program_version SMALLINT;
  v_stamps_required INTEGER;
  v_schedule JSONB;
  v_dessert_id UUID;
BEGIN
  SELECT * INTO v_account
  FROM public.loyalty_accounts
  WHERE id = p_loyalty_account_id
  FOR UPDATE;
  IF NOT FOUND OR v_account.is_suspended THEN
    RAISE EXCEPTION 'Active loyalty account is required to start a cycle';
  END IF;

  SELECT * INTO v_cycle
  FROM public.loyalty_cycles
  WHERE loyalty_account_id = p_loyalty_account_id
    AND status IN ('STARTED', 'IN_PROGRESS', 'REWARD_UNLOCKED')
  ORDER BY cycle_number DESC
  LIMIT 1
  FOR UPDATE;
  IF FOUND THEN
    RETURN v_cycle.id;
  END IF;

  SELECT * INTO v_settings
  FROM public.loyalty_settings
  WHERE singleton_key = TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loyalty settings are not available';
  END IF;

  v_program_version := v_settings.new_cycle_program_version;
  IF v_program_version = 2 THEN
    v_schedule := v_settings.new_cycle_reward_schedule;
    v_stamps_required := (v_schedule->>'stamps_required')::INTEGER;
    SELECT NULLIF(rule->>'free_menu_item_id', '')::UUID
    INTO v_dessert_id
    FROM jsonb_array_elements(v_schedule->'rewards') AS item(rule)
    WHERE rule->>'kind' = 'free_item'
    LIMIT 1;
    IF v_dessert_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.menu_items AS menu_item
      JOIN public.categories AS category
        ON category.id = menu_item.category_id
      WHERE menu_item.id = v_dessert_id
        AND menu_item.is_available = TRUE
        AND menu_item.is_archived = FALSE
        AND category.is_active = TRUE
        AND category.slug ~* '(dessert|sweet)'
    ) THEN
      RAISE EXCEPTION 'Select an available dessert menu item before activating the five-visit program';
    END IF;
  ELSE
    v_stamps_required := v_settings.stamps_required;
    v_schedule := jsonb_build_object(
      'version', 1,
      'stamps_required', v_stamps_required,
      'rewards', jsonb_build_array(
        jsonb_build_object(
          'visit', v_stamps_required,
          'kind', 'discount',
          'discount_type', COALESCE(v_settings.discount_type, 'percentage'),
          'discount_value', v_settings.discount_value,
          'maximum_discount_paise', v_settings.maximum_discount_paise
        )
      ),
      'minimum_bill_paise', v_settings.minimum_bill_paise,
      'validity_days', v_settings.validity_days
    );
  END IF;

  SELECT COALESCE(MAX(cycle_number), 0) + 1
  INTO v_cycle_number
  FROM public.loyalty_cycles
  WHERE loyalty_account_id = p_loyalty_account_id;

  INSERT INTO public.loyalty_cycles (
    loyalty_account_id,
    cycle_number,
    stamp_count,
    status,
    program_version,
    stamps_required_snapshot,
    reward_schedule_snapshot
  )
  VALUES (
    p_loyalty_account_id,
    v_cycle_number,
    0,
    'STARTED',
    v_program_version,
    v_stamps_required,
    v_schedule
  )
  RETURNING id INTO v_cycle.id;

  RETURN v_cycle.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_loyalty_reward_for_milestone(
  p_loyalty_account_id UUID,
  p_cycle_id UUID,
  p_milestone_visit INTEGER
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cycle public.loyalty_cycles;
  v_settings public.loyalty_settings;
  v_rule JSONB;
  v_reward_type TEXT;
  v_discount_type TEXT;
  v_discount_value INTEGER;
  v_maximum_discount_paise INTEGER;
  v_free_menu_item_id UUID;
  v_reward_id UUID;
  v_minimum_bill_paise INTEGER;
  v_validity_days INTEGER;
BEGIN
  SELECT * INTO v_cycle
  FROM public.loyalty_cycles
  WHERE id = p_cycle_id
    AND loyalty_account_id = p_loyalty_account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loyalty cycle not found';
  END IF;

  SELECT rule INTO v_rule
  FROM jsonb_array_elements(v_cycle.reward_schedule_snapshot->'rewards') AS item(rule)
  WHERE (rule->>'visit')::INTEGER = p_milestone_visit
  LIMIT 1;
  IF v_rule IS NULL THEN
    RETURN NULL;
  END IF;

  v_reward_type := v_rule->>'kind';
  IF v_reward_type IS NULL OR v_reward_type NOT IN ('discount', 'free_item') THEN
    RETURN NULL;
  END IF;

  v_discount_type := NULLIF(v_rule->>'discount_type', '');
  v_discount_value := COALESCE((v_rule->>'discount_value')::INTEGER, 0);
  v_maximum_discount_paise :=
    COALESCE((v_rule->>'maximum_discount_paise')::INTEGER, 0);
  v_free_menu_item_id :=
    NULLIF(v_rule->>'free_menu_item_id', '')::UUID;

  IF v_reward_type = 'free_item' AND (
    v_free_menu_item_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.menu_items AS menu_item
      JOIN public.categories AS category
        ON category.id = menu_item.category_id
      WHERE menu_item.id = v_free_menu_item_id
        AND menu_item.is_available = TRUE
        AND menu_item.is_archived = FALSE
        AND category.is_active = TRUE
        AND category.slug ~* '(dessert|sweet)'
    )
  ) THEN
    RAISE EXCEPTION 'The configured free menu item is not available';
  END IF;
  IF v_reward_type = 'discount' AND (
    v_discount_type IS NULL
    OR v_discount_type NOT IN ('percentage', 'fixed')
    OR v_discount_value <= 0
  ) THEN
    RAISE EXCEPTION 'The configured milestone discount is invalid';
  END IF;

  SELECT * INTO v_settings
  FROM public.loyalty_settings
  WHERE singleton_key = TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loyalty settings are not available';
  END IF;
  v_minimum_bill_paise := COALESCE(
    (v_cycle.reward_schedule_snapshot->>'minimum_bill_paise')::INTEGER,
    v_settings.minimum_bill_paise
  );
  v_validity_days := COALESCE(
    (v_cycle.reward_schedule_snapshot->>'validity_days')::INTEGER,
    v_settings.validity_days
  );

  INSERT INTO public.loyalty_rewards (
    loyalty_account_id,
    cycle_id,
    status,
    reward_type,
    milestone_visit,
    discount_type,
    discount_value,
    maximum_discount_paise,
    minimum_bill_paise,
    free_menu_item_id,
    expires_at
  )
  VALUES (
    p_loyalty_account_id,
    p_cycle_id,
    'UNLOCKED',
    v_reward_type,
    p_milestone_visit,
    v_discount_type,
    v_discount_value,
    v_maximum_discount_paise,
    v_minimum_bill_paise,
    v_free_menu_item_id,
    now() + make_interval(days => v_validity_days)
  )
  ON CONFLICT (cycle_id, milestone_visit)
  DO UPDATE SET
    status = 'UNLOCKED',
    reward_type = EXCLUDED.reward_type,
    discount_type = EXCLUDED.discount_type,
    discount_value = EXCLUDED.discount_value,
    maximum_discount_paise = EXCLUDED.maximum_discount_paise,
    minimum_bill_paise = EXCLUDED.minimum_bill_paise,
    free_menu_item_id = EXCLUDED.free_menu_item_id,
    expires_at = EXCLUDED.expires_at,
    unlocked_at = now(),
    redeemed_at = NULL,
    reserved_bill_id = NULL
  WHERE public.loyalty_rewards.status = 'CANCELLED'
  RETURNING id INTO v_reward_id;

  IF v_reward_id IS NULL THEN
    SELECT id INTO v_reward_id
    FROM public.loyalty_rewards
    WHERE cycle_id = p_cycle_id
      AND milestone_visit = p_milestone_visit;
  END IF;
  RETURN v_reward_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.loyalty_reward_discount_for_session(
  p_reward_id UUID,
  p_table_session_id UUID,
  p_eligible_subtotal_paise INTEGER
)
RETURNS TABLE (
  discount_paise INTEGER,
  reward_label TEXT,
  reward_order_item_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reward public.loyalty_rewards;
  v_item public.order_items;
  v_menu_item_name TEXT;
  v_discount INTEGER;
BEGIN
  SELECT * INTO v_reward
  FROM public.loyalty_rewards
  WHERE id = p_reward_id;
  IF NOT FOUND OR v_reward.status <> 'UNLOCKED' THEN
    RAISE EXCEPTION 'Reward is not available';
  END IF;
  IF v_reward.expires_at IS NOT NULL AND v_reward.expires_at < now() THEN
    RAISE EXCEPTION 'Reward has expired';
  END IF;
  IF p_eligible_subtotal_paise < v_reward.minimum_bill_paise THEN
    RETURN QUERY SELECT 0, '', NULL::UUID;
    RETURN;
  END IF;

  IF v_reward.reward_type = 'discount' THEN
    v_discount := public.loyalty_discount_for_bill(
      p_reward_id,
      p_eligible_subtotal_paise
    );
    RETURN QUERY SELECT
      v_discount,
      CASE
        WHEN v_reward.discount_type = 'percentage'
          THEN v_reward.discount_value::TEXT || '% RK Rewards discount'
        ELSE 'RK Rewards discount'
      END,
      NULL::UUID;
    RETURN;
  END IF;

  SELECT oi.* INTO v_item
  FROM public.order_items AS oi
  JOIN public.orders AS o ON o.id = oi.order_id
  WHERE o.table_session_id = p_table_session_id
    AND o.status <> 'CANCELLED'
    AND oi.kitchen_status <> 'CANCELLED'
    AND oi.menu_item_id = v_reward.free_menu_item_id
  ORDER BY oi.created_at, oi.id
  LIMIT 1
  FOR UPDATE OF oi;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 0, '', NULL::UUID;
    RETURN;
  END IF;

  v_discount := LEAST(v_item.unit_price_paise_snapshot, p_eligible_subtotal_paise);
  SELECT title INTO v_menu_item_name
  FROM public.menu_translations
  WHERE entity_type = 'menu_item'
    AND entity_id = v_reward.free_menu_item_id
    AND language_code = 'en'
    AND translation_status = 'approved'
  LIMIT 1;
  RETURN QUERY SELECT
    v_discount,
    'Free dessert: ' || COALESCE(v_menu_item_name, v_item.item_name_snapshot),
    v_item.id;
END;
$$;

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
  v_actor public.profiles;
  v_session public.table_sessions;
  v_order public.orders;
  v_bill public.bills;
  v_account public.loyalty_accounts;
  v_cycle public.loyalty_cycles;
  v_cycle_id UUID;
  v_stamp_id UUID;
  v_reward_id UUID;
  v_stamp_count INTEGER;
  v_customer_meta JSONB;
  v_customer_phone TEXT;
BEGIN
  SELECT * INTO v_actor
  FROM public.profiles
  WHERE id = p_actor_id
    AND is_active = TRUE
    AND account_status = 'active'
    AND role_code IN ('owner', 'manager', 'cashier');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active cashier or management authentication is required';
  END IF;

  SELECT * INTO v_session
  FROM public.table_sessions
  WHERE id = p_table_session_id
  FOR UPDATE;
  IF NOT FOUND OR v_session.customer_user_id IS DISTINCT FROM p_customer_user_id THEN
    RAISE EXCEPTION 'Customer is not linked to this table session';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND table_session_id = p_table_session_id;
  IF NOT FOUND OR v_order.status <> 'COMPLETED' THEN
    RAISE EXCEPTION 'A completed order is required before a stamp can be awarded';
  END IF;

  SELECT * INTO v_bill
  FROM public.bills
  WHERE id = p_bill_id
    AND table_session_id = p_table_session_id
  FOR UPDATE;
  IF NOT FOUND OR v_bill.status <> 'paid'
    OR v_bill.outstanding_paise <> 0
    OR v_bill.amount_paid_paise < v_bill.grand_total_paise THEN
    RAISE EXCEPTION 'The bill must be fully paid before a stamp can be awarded';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.bill_items
    WHERE bill_id = p_bill_id AND order_id = p_order_id
  ) THEN
    RAISE EXCEPTION 'The completed order is not included in this paid bill';
  END IF;

  SELECT id INTO v_stamp_id
  FROM public.loyalty_stamps
  WHERE idempotency_key = p_idempotency_key
     OR table_session_id = p_table_session_id
     OR bill_id = p_bill_id
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'already_processed', TRUE,
      'stamp_id', v_stamp_id
    );
  END IF;

  SELECT * INTO v_account
  FROM public.loyalty_accounts
  WHERE customer_user_id = p_customer_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    SELECT COALESCE(raw_user_meta_data, '{}'::jsonb), COALESCE(phone, '')
    INTO v_customer_meta, v_customer_phone
    FROM auth.users
    WHERE id = p_customer_user_id;
    INSERT INTO public.loyalty_accounts (
      customer_user_id,
      customer_name,
      phone,
      masked_phone,
      email
    )
    VALUES (
      p_customer_user_id,
      COALESCE(v_customer_meta->>'full_name', v_customer_meta->>'name', 'Customer'),
      v_customer_phone,
      CASE
        WHEN v_customer_phone = '' THEN ''
        ELSE '••••••' || RIGHT(v_customer_phone, 4)
      END,
      COALESCE((SELECT email FROM auth.users WHERE id = p_customer_user_id), '')
    )
    RETURNING * INTO v_account;
  END IF;
  IF v_account.is_suspended THEN
    RAISE EXCEPTION 'Customer loyalty participation is suspended';
  END IF;

  SELECT * INTO v_cycle
  FROM public.loyalty_cycles
  WHERE loyalty_account_id = v_account.id
    AND status IN ('STARTED', 'IN_PROGRESS', 'REWARD_UNLOCKED')
  ORDER BY cycle_number DESC
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN
    v_cycle_id := public.start_loyalty_cycle(v_account.id);
    SELECT * INTO v_cycle
    FROM public.loyalty_cycles
    WHERE id = v_cycle_id
    FOR UPDATE;
  END IF;
  IF v_cycle.status = 'REWARD_UNLOCKED' THEN
    RAISE EXCEPTION 'Redeem the final reward before starting another loyalty cycle';
  END IF;

  INSERT INTO public.loyalty_stamps (
    loyalty_account_id,
    cycle_id,
    table_session_id,
    order_id,
    bill_id,
    awarded_by,
    idempotency_key
  )
  VALUES (
    v_account.id,
    v_cycle.id,
    p_table_session_id,
    p_order_id,
    p_bill_id,
    p_actor_id,
    p_idempotency_key
  )
  RETURNING id INTO v_stamp_id;

  v_stamp_count := v_cycle.stamp_count + 1;
  IF v_stamp_count > v_cycle.stamps_required_snapshot THEN
    RAISE EXCEPTION 'Loyalty cycle is already complete';
  END IF;
  UPDATE public.loyalty_cycles
  SET stamp_count = v_stamp_count,
      status = CASE
        WHEN v_stamp_count >= stamps_required_snapshot THEN 'REWARD_UNLOCKED'
        ELSE 'IN_PROGRESS'
      END,
      unlocked_at = CASE
        WHEN v_stamp_count >= stamps_required_snapshot THEN now()
        ELSE unlocked_at
      END
  WHERE id = v_cycle.id;

  v_reward_id := public.create_loyalty_reward_for_milestone(
    v_account.id,
    v_cycle.id,
    v_stamp_count
  );
  INSERT INTO public.loyalty_notifications (
    loyalty_account_id,
    notification_type,
    title,
    message
  )
  VALUES (
    v_account.id,
    CASE WHEN v_reward_id IS NULL THEN 'STAMP_AWARDED' ELSE 'REWARD_UNLOCKED' END,
    CASE WHEN v_reward_id IS NULL THEN 'Digital stamp awarded' ELSE 'Reward unlocked' END,
    CASE
      WHEN v_reward_id IS NULL THEN
        v_stamp_count::TEXT || ' of ' || v_cycle.stamps_required_snapshot::TEXT || ' visits completed.'
      ELSE
        'A loyalty reward was unlocked and is available for your next eligible visit.'
    END
  );

  RETURN jsonb_build_object(
    'stamp_id', v_stamp_id,
    'stamp_count', v_stamp_count,
    'stamps_required', v_cycle.stamps_required_snapshot,
    'reward_id', v_reward_id,
    'already_processed', FALSE
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_loyalty_cycle(
  p_loyalty_account_id UUID,
  p_actor_id UUID,
  p_adjustment_type TEXT,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.profiles;
  v_account public.loyalty_accounts;
  v_cycle public.loyalty_cycles;
  v_before_count INTEGER := 0;
  v_after_count INTEGER := 0;
  v_reward_id UUID;
  v_was_suspended BOOLEAN;
BEGIN
  SELECT * INTO v_actor
  FROM public.profiles
  WHERE id = p_actor_id
    AND is_active = TRUE
    AND account_status = 'active'
    AND role_code = 'owner';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the active owner can adjust loyalty history';
  END IF;
  IF p_adjustment_type NOT IN ('ADD_STAMP', 'REMOVE_STAMP', 'SUSPEND', 'UNSUSPEND')
    OR length(btrim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A valid adjustment type and reason are required';
  END IF;

  SELECT * INTO v_account
  FROM public.loyalty_accounts
  WHERE id = p_loyalty_account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loyalty account not found';
  END IF;
  v_was_suspended := v_account.is_suspended;

  SELECT * INTO v_cycle
  FROM public.loyalty_cycles
  WHERE loyalty_account_id = p_loyalty_account_id
    AND status IN ('STARTED', 'IN_PROGRESS', 'REWARD_UNLOCKED')
  ORDER BY cycle_number DESC
  LIMIT 1
  FOR UPDATE;

  IF p_adjustment_type IN ('ADD_STAMP', 'REMOVE_STAMP') THEN
    IF NOT FOUND AND p_adjustment_type = 'ADD_STAMP' THEN
      PERFORM public.start_loyalty_cycle(p_loyalty_account_id);
      SELECT * INTO v_cycle
      FROM public.loyalty_cycles
      WHERE loyalty_account_id = p_loyalty_account_id
        AND status IN ('STARTED', 'IN_PROGRESS', 'REWARD_UNLOCKED')
      ORDER BY cycle_number DESC
      LIMIT 1
      FOR UPDATE;
    END IF;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No active loyalty cycle is available to adjust';
    END IF;
    IF v_account.is_suspended THEN
      RAISE EXCEPTION 'Suspended loyalty accounts cannot be adjusted';
    END IF;

    v_before_count := v_cycle.stamp_count;
    IF p_adjustment_type = 'ADD_STAMP' THEN
      IF v_cycle.stamp_count >= v_cycle.stamps_required_snapshot THEN
        RAISE EXCEPTION 'The active cycle already has its maximum stamp count';
      END IF;
      v_after_count := v_cycle.stamp_count + 1;
    ELSE
      IF v_cycle.stamp_count = 0 THEN
        RAISE EXCEPTION 'The active cycle has no stamp to remove';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.loyalty_rewards
        WHERE cycle_id = v_cycle.id
          AND milestone_visit > v_cycle.stamp_count - 1
          AND (status = 'REDEEMED' OR reserved_bill_id IS NOT NULL)
      ) THEN
        RAISE EXCEPTION 'A reserved or redeemed reward cannot be reversed';
      END IF;
      v_after_count := v_cycle.stamp_count - 1;
      UPDATE public.loyalty_rewards
      SET status = 'CANCELLED'
      WHERE cycle_id = v_cycle.id
        AND milestone_visit > v_after_count
        AND status = 'UNLOCKED'
        AND reserved_bill_id IS NULL;
    END IF;

    UPDATE public.loyalty_cycles
    SET stamp_count = v_after_count,
        status = CASE
          WHEN v_after_count >= stamps_required_snapshot THEN 'REWARD_UNLOCKED'
          WHEN v_after_count > 0 THEN 'IN_PROGRESS'
          ELSE 'STARTED'
        END,
        unlocked_at = CASE
          WHEN v_after_count >= stamps_required_snapshot THEN COALESCE(unlocked_at, now())
          ELSE NULL
        END,
        redeemed_at = NULL
    WHERE id = v_cycle.id;

    IF p_adjustment_type = 'ADD_STAMP' THEN
      v_reward_id := public.create_loyalty_reward_for_milestone(
        p_loyalty_account_id,
        v_cycle.id,
        v_after_count
      );
    END IF;
  ELSE
    UPDATE public.loyalty_accounts
    SET is_suspended = (p_adjustment_type = 'SUSPEND'),
        updated_at = now()
    WHERE id = p_loyalty_account_id
    RETURNING * INTO v_account;
  END IF;

  INSERT INTO public.loyalty_adjustments (
    loyalty_account_id,
    actor_id,
    adjustment_type,
    reason,
    stamp_count_before,
    stamp_count_after,
    before_state,
    after_state
  )
  VALUES (
    p_loyalty_account_id,
    p_actor_id,
    p_adjustment_type,
    btrim(p_reason),
    v_before_count,
    v_after_count,
    jsonb_build_object(
      'is_suspended', v_was_suspended,
      'cycle_id', v_cycle.id,
      'stamp_count', v_before_count
    ),
    jsonb_build_object(
      'is_suspended', CASE
        WHEN p_adjustment_type = 'SUSPEND' THEN TRUE
        WHEN p_adjustment_type = 'UNSUSPEND' THEN FALSE
        ELSE v_was_suspended
      END,
      'cycle_id', v_cycle.id,
      'stamp_count', v_after_count,
      'reward_id', v_reward_id
    )
  );

  INSERT INTO public.audit_logs (
    actor_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    after_state
  )
  VALUES (
    p_actor_id,
    v_actor.role_code,
    'loyalty.account.adjusted',
    'loyalty_accounts',
    p_loyalty_account_id::TEXT,
    jsonb_build_object(
      'adjustment_type', p_adjustment_type,
      'reason', btrim(p_reason),
      'stamp_count_before', v_before_count,
      'stamp_count_after', v_after_count,
      'reward_id', v_reward_id
    )
  );

  RETURN jsonb_build_object(
    'adjusted', TRUE,
    'stamp_count_before', v_before_count,
    'stamp_count_after', v_after_count,
    'reward_id', v_reward_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_immutable_bill()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_immutable = TRUE THEN
      RAISE EXCEPTION 'Finalized invoices cannot be deleted. Issue a credit note or authorized cancellation instead.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.is_immutable = TRUE THEN
    IF NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
       OR NEW.table_session_id IS DISTINCT FROM OLD.table_session_id
       OR NEW.restaurant_snapshot IS DISTINCT FROM OLD.restaurant_snapshot
       OR NEW.subtotal_paise IS DISTINCT FROM OLD.subtotal_paise
       OR NEW.discount_paise IS DISTINCT FROM OLD.discount_paise
       OR NEW.discount_reason IS DISTINCT FROM OLD.discount_reason
       OR NEW.loyalty_discount_paise IS DISTINCT FROM OLD.loyalty_discount_paise
       OR NEW.taxable_paise IS DISTINCT FROM OLD.taxable_paise
       OR NEW.loyalty_reward_id IS DISTINCT FROM OLD.loyalty_reward_id
       OR NEW.loyalty_reward_label IS DISTINCT FROM OLD.loyalty_reward_label
       OR NEW.loyalty_reward_order_item_id IS DISTINCT FROM OLD.loyalty_reward_order_item_id
       OR NEW.tax_rate_bps IS DISTINCT FROM OLD.tax_rate_bps
       OR NEW.tax_amount_paise IS DISTINCT FROM OLD.tax_amount_paise
       OR NEW.tax_breakdown IS DISTINCT FROM OLD.tax_breakdown
       OR NEW.service_charge_paise IS DISTINCT FROM OLD.service_charge_paise
       OR NEW.grand_total_paise IS DISTINCT FROM OLD.grand_total_paise
    THEN
      RAISE EXCEPTION 'Finalized invoice % financial lines are immutable.', OLD.invoice_number;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_bill_with_loyalty_internal(
  p_table_session_id UUID,
  p_discount_paise INTEGER,
  p_discount_reason TEXT,
  p_actor_id UUID,
  p_idempotency_key TEXT,
  p_loyalty_reward_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing RECORD;
  v_session public.table_sessions;
  v_settings public.restaurant_settings;
  v_loyalty_settings public.loyalty_settings;
  v_account public.loyalty_accounts;
  v_reward public.loyalty_rewards;
  v_bill_id UUID;
  v_invoice_number TEXT;
  v_subtotal INTEGER := 0;
  v_eligible_subtotal INTEGER := 0;
  v_loyalty_discount INTEGER := 0;
  v_discounted_subtotal INTEGER := 0;
  v_taxable_subtotal INTEGER := 0;
  v_taxable INTEGER := 0;
  v_tax_amount INTEGER := 0;
  v_cgst_amount INTEGER := 0;
  v_sgst_amount INTEGER := 0;
  v_service_charge INTEGER := 0;
  v_grand_total INTEGER := 0;
  v_tax_rate_bps INTEGER := 0;
  v_tax_breakdown JSONB := '[]'::jsonb;
  v_reward_label TEXT := '';
  v_reward_order_item_id UUID;
  v_item RECORD;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, invoice_number, grand_total_paise, status,
      loyalty_reward_id, loyalty_discount_paise, loyalty_reward_label,
      loyalty_reward_order_item_id
    INTO v_existing
    FROM public.bills
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'bill_id', v_existing.id,
        'invoice_number', v_existing.invoice_number,
        'grand_total_paise', v_existing.grand_total_paise,
        'status', v_existing.status,
        'loyalty_reward_id', v_existing.loyalty_reward_id,
        'loyalty_discount_paise', v_existing.loyalty_discount_paise,
        'loyalty_reward_label', v_existing.loyalty_reward_label,
        'loyalty_reward_order_item_id', v_existing.loyalty_reward_order_item_id,
        'idempotent_replay', TRUE
      );
    END IF;
  END IF;

  SELECT * INTO v_session
  FROM public.table_sessions
  WHERE id = p_table_session_id
  FOR UPDATE;
  IF NOT FOUND OR v_session.status IN ('closed', 'void') THEN
    RAISE EXCEPTION 'Cannot generate bill for closed or void session.';
  END IF;

  SELECT id, invoice_number, grand_total_paise, status,
    loyalty_reward_id, loyalty_discount_paise, loyalty_reward_label,
    loyalty_reward_order_item_id
  INTO v_existing
  FROM public.bills
  WHERE table_session_id = p_table_session_id
    AND status IN ('draft', 'finalized', 'partially_paid', 'paid');
  IF FOUND THEN
    RETURN jsonb_build_object(
      'bill_id', v_existing.id,
      'invoice_number', v_existing.invoice_number,
      'grand_total_paise', v_existing.grand_total_paise,
      'status', v_existing.status,
      'loyalty_reward_id', v_existing.loyalty_reward_id,
      'loyalty_discount_paise', v_existing.loyalty_discount_paise,
      'loyalty_reward_label', v_existing.loyalty_reward_label,
      'loyalty_reward_order_item_id', v_existing.loyalty_reward_order_item_id,
      'already_exists', TRUE
    );
  END IF;

  SELECT * INTO v_settings
  FROM public.restaurant_settings
  WHERE singleton_key = TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant billing settings are not available.';
  END IF;
  IF v_settings.tax_enabled AND (
    NOT v_settings.tax_verified
    OR btrim(v_settings.tax_verification_reference) = ''
    OR v_settings.tax_rate_bps <= 0
  ) THEN
    RAISE EXCEPTION 'Tax is enabled but has no valid tax-professional-verified rate and treatment. Update tax settings before finalizing invoices.';
  END IF;
  IF p_discount_paise < 0 THEN
    RAISE EXCEPTION 'Discount cannot be negative.';
  END IF;
  IF p_discount_paise > 0 AND btrim(COALESCE(p_discount_reason, '')) = '' THEN
    RAISE EXCEPTION 'An authorized discount reason is required.';
  END IF;

  SELECT COALESCE(SUM(oi.line_total_paise), 0)::INTEGER
  INTO v_subtotal
  FROM public.order_items AS oi
  JOIN public.orders AS o ON o.id = oi.order_id
  WHERE o.table_session_id = p_table_session_id
    AND o.status <> 'CANCELLED'
    AND oi.kitchen_status <> 'CANCELLED';
  IF v_subtotal = 0 THEN
    RAISE EXCEPTION 'No billable items found for this table session.';
  END IF;
  IF p_discount_paise > v_subtotal THEN
    RAISE EXCEPTION 'Discount exceeds subtotal.';
  END IF;

  SELECT * INTO v_loyalty_settings
  FROM public.loyalty_settings
  WHERE singleton_key = TRUE;
  IF FOUND AND v_session.customer_user_id IS NOT NULL THEN
    SELECT * INTO v_account
    FROM public.loyalty_accounts
    WHERE customer_user_id = v_session.customer_user_id;
    IF p_loyalty_reward_id IS NOT NULL AND (
      NOT FOUND OR v_account.is_suspended
    ) THEN
      RAISE EXCEPTION 'This Google account is not eligible to use RK Rewards.';
    END IF;

    IF FOUND AND NOT v_account.is_suspended THEN
      IF p_loyalty_reward_id IS NOT NULL THEN
        SELECT * INTO v_reward
        FROM public.loyalty_rewards
        WHERE id = p_loyalty_reward_id
          AND loyalty_account_id = v_account.id
        FOR UPDATE;
        IF NOT FOUND OR v_reward.status <> 'UNLOCKED'
          OR v_reward.reserved_bill_id IS NOT NULL THEN
          RAISE EXCEPTION 'The selected RK Rewards benefit is no longer available.';
        END IF;
        IF EXISTS (
          SELECT 1
          FROM public.loyalty_rewards AS earlier
          WHERE earlier.loyalty_account_id = v_account.id
            AND earlier.status = 'UNLOCKED'
            AND earlier.reserved_bill_id IS NULL
            AND (earlier.expires_at IS NULL OR earlier.expires_at >= now())
            AND (earlier.unlocked_at, earlier.id) <
              (v_reward.unlocked_at, v_reward.id)
        ) THEN
          RAISE EXCEPTION 'Redeem the oldest available RK Rewards benefit first.';
        END IF;
      ELSE
        SELECT * INTO v_reward
        FROM public.loyalty_rewards
        WHERE loyalty_account_id = v_account.id
          AND status = 'UNLOCKED'
          AND reserved_bill_id IS NULL
          AND (expires_at IS NULL OR expires_at >= now())
        ORDER BY unlocked_at, id
        LIMIT 1
        FOR UPDATE;
      END IF;

      IF FOUND THEN
        IF v_reward.expires_at IS NOT NULL AND v_reward.expires_at < now() THEN
          RAISE EXCEPTION 'The RK Rewards benefit has expired.';
        END IF;
        SELECT COALESCE(SUM(oi.line_total_paise), 0)::INTEGER
        INTO v_eligible_subtotal
        FROM public.order_items AS oi
        JOIN public.orders AS o ON o.id = oi.order_id
        JOIN public.menu_items AS mi ON mi.id = oi.menu_item_id
        WHERE o.table_session_id = p_table_session_id
          AND o.status <> 'CANCELLED'
          AND oi.kitchen_status <> 'CANCELLED'
          AND (
            (
              cardinality(v_loyalty_settings.eligible_category_ids) = 0
              AND cardinality(v_loyalty_settings.eligible_menu_item_ids) = 0
            )
            OR mi.category_id = ANY(v_loyalty_settings.eligible_category_ids)
            OR mi.id = ANY(v_loyalty_settings.eligible_menu_item_ids)
          );
        IF v_eligible_subtotal >= v_reward.minimum_bill_paise
          AND v_eligible_subtotal > 0 THEN
          IF NOT v_loyalty_settings.can_combine_discounts AND p_discount_paise > 0 THEN
            RAISE EXCEPTION 'Other authorized discounts cannot be combined with the RK Rewards benefit.';
          END IF;
          SELECT result.discount_paise, result.reward_label, result.reward_order_item_id
          INTO v_loyalty_discount, v_reward_label, v_reward_order_item_id
          FROM public.loyalty_reward_discount_for_session(
            v_reward.id,
            p_table_session_id,
            v_eligible_subtotal
          ) AS result;
        ELSE
          v_reward := NULL;
        END IF;
        IF COALESCE(v_loyalty_discount, 0) <= 0 THEN
          v_reward := NULL;
          v_loyalty_discount := 0;
          v_reward_label := '';
          v_reward_order_item_id := NULL;
        END IF;
      END IF;
    END IF;
  ELSIF p_loyalty_reward_id IS NOT NULL THEN
    RAISE EXCEPTION 'A customer Google account must be linked before applying an RK Rewards benefit.';
  END IF;

  v_discounted_subtotal := v_subtotal - p_discount_paise - v_loyalty_discount;
  v_taxable_subtotal := v_subtotal - p_discount_paise -
    CASE
      WHEN v_settings.tax_discount_reduces_taxable_value THEN v_loyalty_discount
      ELSE 0
    END;
  v_service_charge := round(v_discounted_subtotal * v_settings.service_charge_bps / 10000.0)::INTEGER;
  IF v_settings.tax_enabled THEN
    v_tax_rate_bps := v_settings.tax_rate_bps;
    IF v_tax_rate_bps > 0 THEN
      IF v_settings.tax_inclusive THEN
        v_tax_amount := round(
          v_taxable_subtotal * v_tax_rate_bps::NUMERIC /
          (10000 + v_tax_rate_bps)
        )::INTEGER;
        v_taxable := v_taxable_subtotal - v_tax_amount;
        v_grand_total := v_discounted_subtotal + v_service_charge;
      ELSE
        v_taxable := v_taxable_subtotal + v_service_charge;
        v_tax_amount := round(
          (v_taxable_subtotal + v_service_charge) *
          v_tax_rate_bps / 10000.0
        )::INTEGER;
        v_grand_total := v_discounted_subtotal + v_service_charge + v_tax_amount;
      END IF;
      IF v_settings.tax_treatment = 'cgst_sgst' THEN
        v_cgst_amount := round(v_tax_amount / 2.0)::INTEGER;
        v_sgst_amount := v_tax_amount - v_cgst_amount;
        v_tax_breakdown := jsonb_build_array(
          jsonb_build_object(
            'name', 'CGST',
            'rate_bps', v_tax_rate_bps / 2.0,
            'amount_paise', v_cgst_amount,
            'inclusive', v_settings.tax_inclusive
          ),
          jsonb_build_object(
            'name', 'SGST',
            'rate_bps', v_tax_rate_bps / 2.0,
            'amount_paise', v_sgst_amount,
            'inclusive', v_settings.tax_inclusive
          )
        );
      ELSE
        v_tax_breakdown := jsonb_build_array(
          jsonb_build_object(
            'name', v_settings.tax_name,
            'rate_bps', v_tax_rate_bps,
            'amount_paise', v_tax_amount,
            'inclusive', v_settings.tax_inclusive
          )
        );
      END IF;
    ELSE
      v_taxable := v_discounted_subtotal;
      v_grand_total := v_discounted_subtotal + v_service_charge;
    END IF;
  ELSE
    v_taxable := v_discounted_subtotal;
    v_grand_total := v_discounted_subtotal + v_service_charge;
  END IF;

  v_invoice_number := v_settings.invoice_prefix || '-' ||
    to_char(now(), 'YYYYMM') || '-' ||
    lpad(nextval('invoice_number_seq')::TEXT, 5, '0');

  INSERT INTO public.bills (
    invoice_number,
    table_session_id,
    table_id,
    status,
    restaurant_snapshot,
    subtotal_paise,
    discount_paise,
    discount_reason,
    loyalty_discount_paise,
    taxable_paise,
    loyalty_reward_id,
    loyalty_reward_label,
    loyalty_reward_order_item_id,
    discount_authorized_by,
    tax_rate_bps,
    tax_amount_paise,
    tax_breakdown,
    service_charge_paise,
    grand_total_paise,
    amount_paid_paise,
    outstanding_paise,
    is_immutable,
    idempotency_key,
    finalized_at,
    finalized_by
  )
  VALUES (
    v_invoice_number,
    p_table_session_id,
    v_session.table_id,
    'finalized',
    jsonb_build_object(
      'brand_name', v_settings.brand_name,
      'address', v_settings.address,
      'phone', v_settings.phone,
      'email', v_settings.email,
      'tax_registration_label', v_settings.tax_registration_label,
      'tax_registration_number', v_settings.tax_registration_number,
      'invoice_footer', v_settings.invoice_footer,
      'currency_code', v_settings.currency_code,
      'currency_symbol', v_settings.currency_symbol,
      'tax_name', v_settings.tax_name,
      'tax_treatment', v_settings.tax_treatment,
      'tax_discount_reduces_taxable_value', v_settings.tax_discount_reduces_taxable_value,
      'tax_inclusive', v_settings.tax_inclusive,
      'tax_verification_reference', v_settings.tax_verification_reference
    ),
    v_subtotal,
    p_discount_paise,
    COALESCE(p_discount_reason, ''),
    v_loyalty_discount,
    v_taxable,
    CASE WHEN v_loyalty_discount > 0 THEN v_reward.id ELSE NULL END,
    v_reward_label,
    v_reward_order_item_id,
    CASE WHEN p_discount_paise > 0 THEN p_actor_id ELSE NULL END,
    v_tax_rate_bps,
    v_tax_amount,
    v_tax_breakdown,
    v_service_charge,
    v_grand_total,
    0,
    v_grand_total,
    FALSE,
    COALESCE(p_idempotency_key, gen_random_uuid()::TEXT),
    now(),
    p_actor_id
  )
  RETURNING id INTO v_bill_id;

  IF v_loyalty_discount > 0 THEN
    UPDATE public.loyalty_rewards
    SET reserved_bill_id = v_bill_id
    WHERE id = v_reward.id
      AND status = 'UNLOCKED'
      AND reserved_bill_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The RK Rewards benefit was reserved by another invoice.';
    END IF;
  END IF;

  FOR v_item IN
    SELECT oi.*
    FROM public.order_items AS oi
    JOIN public.orders AS o ON o.id = oi.order_id
    WHERE o.table_session_id = p_table_session_id
      AND o.status <> 'CANCELLED'
      AND oi.kitchen_status <> 'CANCELLED'
  LOOP
    INSERT INTO public.bill_items (
      bill_id,
      order_id,
      order_item_id,
      item_name_snapshot,
      quantity,
      unit_price_paise,
      addons_total_paise,
      line_total_paise
    )
    VALUES (
      v_bill_id,
      v_item.order_id,
      v_item.id,
      v_item.item_name_snapshot,
      v_item.quantity,
      v_item.unit_price_paise_snapshot,
      v_item.addons_total_paise,
      v_item.line_total_paise
    );
  END LOOP;

  UPDATE public.bills SET is_immutable = TRUE WHERE id = v_bill_id;
  UPDATE public.table_sessions
  SET status = 'bill_requested',
      bill_requested_at = COALESCE(bill_requested_at, now())
  WHERE id = p_table_session_id;
  UPDATE public.dining_tables
  SET occupancy_status = 'bill_requested'
  WHERE id = v_session.table_id;

  INSERT INTO public.audit_logs (
    actor_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    after_state
  )
  VALUES (
    p_actor_id,
    'staff',
    'bill.finalized',
    'bills',
    v_bill_id::TEXT,
    jsonb_build_object(
      'invoice_number', v_invoice_number,
      'subtotal_paise', v_subtotal,
      'discount_paise', p_discount_paise,
      'loyalty_discount_paise', v_loyalty_discount,
      'loyalty_reward_label', v_reward_label,
      'taxable_paise', v_taxable,
      'tax_breakdown', v_tax_breakdown,
      'loyalty_reward_id', CASE WHEN v_loyalty_discount > 0 THEN v_reward.id ELSE NULL END,
      'grand_total_paise', v_grand_total
    )
  );

  RETURN jsonb_build_object(
    'bill_id', v_bill_id,
    'invoice_number', v_invoice_number,
    'grand_total_paise', v_grand_total,
    'loyalty_reward_id', CASE WHEN v_loyalty_discount > 0 THEN v_reward.id ELSE NULL END,
    'loyalty_discount_paise', v_loyalty_discount,
    'loyalty_reward_label', v_reward_label,
    'loyalty_reward_order_item_id', v_reward_order_item_id,
    'taxable_paise', v_taxable,
    'tax_breakdown', v_tax_breakdown,
    'status', 'finalized',
    'idempotent_replay', FALSE
  );
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_bill_with_loyalty_internal(
  UUID, INTEGER, TEXT, UUID, TEXT, UUID
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_loyalty_reward_after_bill_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reward public.loyalty_rewards;
  v_session public.table_sessions;
  v_cycle public.loyalty_cycles;
  v_new_cycle_id UUID;
  v_is_final_reward BOOLEAN;
  v_reward_label TEXT;
BEGIN
  IF NEW.status <> 'paid' OR OLD.status = 'paid'
    OR NEW.loyalty_reward_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_reward
  FROM public.loyalty_rewards
  WHERE id = NEW.loyalty_reward_id
  FOR UPDATE;
  IF NOT FOUND OR v_reward.status <> 'UNLOCKED'
    OR v_reward.reserved_bill_id IS DISTINCT FROM NEW.id THEN
    RAISE EXCEPTION 'RK Rewards reservation is not valid for this paid invoice.';
  END IF;

  SELECT * INTO v_session
  FROM public.table_sessions
  WHERE id = NEW.table_session_id;
  IF NOT FOUND OR v_session.customer_user_id IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM public.loyalty_accounts
      WHERE id = v_reward.loyalty_account_id
        AND customer_user_id = v_session.customer_user_id
        AND is_suspended = FALSE
    ) THEN
    RAISE EXCEPTION 'Paid invoice is no longer linked to the RK Rewards customer.';
  END IF;
  IF NEW.finalized_by IS NULL THEN
    RAISE EXCEPTION 'A staff-authorized invoice is required to redeem RK Rewards.';
  END IF;

  SELECT * INTO v_cycle
  FROM public.loyalty_cycles
  WHERE id = v_reward.cycle_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The reward cycle no longer exists.';
  END IF;
  v_is_final_reward := v_reward.milestone_visit = v_cycle.stamps_required_snapshot;
  v_reward_label := COALESCE(NULLIF(NEW.loyalty_reward_label, ''), 'RK Rewards benefit');

  INSERT INTO public.loyalty_redemptions (
    reward_id,
    loyalty_account_id,
    bill_id,
    cashier_id,
    discount_paise,
    reward_type,
    free_menu_item_id,
    idempotency_key
  )
  VALUES (
    v_reward.id,
    v_reward.loyalty_account_id,
    NEW.id,
    NEW.finalized_by,
    NEW.loyalty_discount_paise,
    v_reward.reward_type,
    v_reward.free_menu_item_id,
    'redeem_' || v_reward.id::TEXT || '_' || NEW.id::TEXT
  );

  UPDATE public.loyalty_rewards
  SET status = 'REDEEMED', redeemed_at = now()
  WHERE id = v_reward.id;

  IF v_is_final_reward THEN
    UPDATE public.loyalty_cycles
    SET status = 'REDEEMED', redeemed_at = now()
    WHERE id = v_cycle.id
      AND status = 'REWARD_UNLOCKED';
    v_new_cycle_id := public.start_loyalty_cycle(v_reward.loyalty_account_id);
  END IF;

  INSERT INTO public.loyalty_notifications (
    loyalty_account_id,
    notification_type,
    title,
    message
  )
  VALUES (
    v_reward.loyalty_account_id,
    'REWARD_REDEEMED',
    'Reward redeemed',
    CASE
      WHEN v_is_final_reward THEN
        v_reward_label || ' was applied to your paid visit. A new loyalty cycle has started.'
      ELSE
        v_reward_label || ' was applied to your paid visit.'
    END
  );

  INSERT INTO public.audit_logs (
    actor_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    after_state
  )
  VALUES (
    NEW.finalized_by,
    'staff',
    'loyalty.reward_redeemed',
    'loyalty_rewards',
    v_reward.id::TEXT,
    jsonb_build_object(
      'bill_id', NEW.id,
      'discount_paise', NEW.loyalty_discount_paise,
      'reward_type', v_reward.reward_type,
      'milestone_visit', v_reward.milestone_visit,
      'new_cycle_id', v_new_cycle_id
    )
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_complete_loyalty_reward_after_bill_payment
  ON public.bills;
CREATE TRIGGER trg_complete_loyalty_reward_after_bill_payment
  AFTER UPDATE OF status ON public.bills
  FOR EACH ROW
  WHEN (NEW.status = 'paid' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.complete_loyalty_reward_after_bill_payment();

REVOKE ALL ON FUNCTION public.complete_loyalty_reward_after_bill_payment()
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.start_loyalty_cycle(UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.adjust_loyalty_cycle(UUID, UUID, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_loyalty_reward_for_milestone(UUID, UUID, INTEGER)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.loyalty_reward_discount_for_session(UUID, UUID, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_loyalty_cycle(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.adjust_loyalty_cycle(UUID, UUID, TEXT, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.create_loyalty_reward_for_milestone(UUID, UUID, INTEGER)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.loyalty_reward_discount_for_session(UUID, UUID, INTEGER)
  TO service_role;

COMMIT;
