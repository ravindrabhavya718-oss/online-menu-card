ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS tax_treatment TEXT NOT NULL DEFAULT 'single'
    CHECK (tax_treatment IN ('single', 'cgst_sgst')),
  ADD COLUMN IF NOT EXISTS tax_discount_reduces_taxable_value BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tax_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tax_verification_reference TEXT NOT NULL DEFAULT '';

ALTER TABLE public.bills
  ADD COLUMN IF NOT EXISTS loyalty_discount_paise INTEGER NOT NULL DEFAULT 0
    CHECK (loyalty_discount_paise >= 0),
  ADD COLUMN IF NOT EXISTS taxable_paise INTEGER NULL
    CHECK (taxable_paise IS NULL OR taxable_paise >= 0),
  ADD COLUMN IF NOT EXISTS loyalty_reward_id UUID NULL
    REFERENCES public.loyalty_rewards(id) ON DELETE RESTRICT;

ALTER TABLE public.loyalty_rewards
  ADD COLUMN IF NOT EXISTS reserved_bill_id UUID NULL
    REFERENCES public.bills(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_loyalty_reward_reserved_bill
  ON public.loyalty_rewards (reserved_bill_id)
  WHERE reserved_bill_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_loyalty_redemption_bill
  ON public.loyalty_redemptions (bill_id);

UPDATE public.loyalty_settings
SET stamps_required = 6,
    discount_type = 'percentage',
    discount_value = 50,
    maximum_discount_paise = 0,
    applies_to_next_bill = TRUE,
    can_combine_discounts = FALSE,
    is_configured = TRUE
WHERE singleton_key = TRUE;

UPDATE public.loyalty_rewards
SET discount_type = 'percentage',
    discount_value = 50,
    maximum_discount_paise = 0
WHERE status = 'UNLOCKED';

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
  v_item RECORD;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, invoice_number, grand_total_paise, status,
      loyalty_reward_id, loyalty_discount_paise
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
    loyalty_reward_id, loyalty_discount_paise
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
  IF p_discount_paise < 0 OR p_discount_paise > 0 THEN
    IF p_discount_paise < 0 THEN
      RAISE EXCEPTION 'Discount cannot be negative.';
    END IF;
    IF btrim(COALESCE(p_discount_reason, '')) = '' THEN
      RAISE EXCEPTION 'An authorized discount reason is required.';
    END IF;
  END IF;

  SELECT COALESCE(SUM(oi.line_total_paise), 0)::INTEGER
  INTO v_subtotal
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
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
      ELSE
        SELECT * INTO v_reward
        FROM public.loyalty_rewards
        WHERE loyalty_account_id = v_account.id
          AND status = 'UNLOCKED'
          AND reserved_bill_id IS NULL
          AND (expires_at IS NULL OR expires_at >= now())
        ORDER BY unlocked_at
        LIMIT 1
        FOR UPDATE;
      END IF;

      IF FOUND THEN
        IF v_reward.expires_at IS NOT NULL AND v_reward.expires_at < now() THEN
          RAISE EXCEPTION 'The RK Rewards benefit has expired.';
        END IF;
        SELECT COALESCE(SUM(oi.line_total_paise), 0)::INTEGER
        INTO v_eligible_subtotal
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        JOIN public.menu_items mi ON mi.id = oi.menu_item_id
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
          v_loyalty_discount := round(v_eligible_subtotal * 0.50)::INTEGER;
        ELSE
          v_reward := NULL;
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
    invoice_number, table_session_id, table_id, status,
    restaurant_snapshot, subtotal_paise, discount_paise, discount_reason,
    loyalty_discount_paise, taxable_paise, loyalty_reward_id,
    discount_authorized_by, tax_rate_bps, tax_amount_paise, tax_breakdown,
    service_charge_paise, grand_total_paise, amount_paid_paise,
    outstanding_paise, is_immutable, idempotency_key, finalized_at,
    finalized_by
  )
  VALUES (
    v_invoice_number, p_table_session_id, v_session.table_id, 'finalized',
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
    v_subtotal, p_discount_paise, COALESCE(p_discount_reason, ''),
    v_loyalty_discount, v_taxable,
    CASE WHEN v_loyalty_discount > 0 THEN v_reward.id ELSE NULL END,
    CASE WHEN p_discount_paise > 0 THEN p_actor_id ELSE NULL END,
    v_tax_rate_bps, v_tax_amount, v_tax_breakdown,
    v_service_charge, v_grand_total, 0, v_grand_total, FALSE,
    COALESCE(p_idempotency_key, gen_random_uuid()::TEXT), now(), p_actor_id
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
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE o.table_session_id = p_table_session_id
      AND o.status <> 'CANCELLED'
      AND oi.kitchen_status <> 'CANCELLED'
  LOOP
    INSERT INTO public.bill_items (
      bill_id, order_id, order_item_id, item_name_snapshot,
      quantity, unit_price_paise, addons_total_paise, line_total_paise
    )
    VALUES (
      v_bill_id, v_item.order_id, v_item.id, v_item.item_name_snapshot,
      v_item.quantity, v_item.unit_price_paise_snapshot,
      v_item.addons_total_paise, v_item.line_total_paise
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
    actor_id, actor_role, action, entity_type, entity_id, after_state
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

DROP FUNCTION public.consolidate_and_finalize_bill(
  UUID, INTEGER, TEXT, UUID, TEXT
);

CREATE OR REPLACE FUNCTION public.consolidate_and_finalize_bill(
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
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' AND (
    auth.uid() IS NULL
    OR p_actor_id IS DISTINCT FROM auth.uid()
    OR NOT public.has_staff_role(ARRAY['owner', 'manager', 'cashier'])
  ) THEN
    RAISE EXCEPTION 'Active cashier or management authentication is required';
  END IF;
  RETURN public.finalize_bill_with_loyalty_internal(
    p_table_session_id,
    p_discount_paise,
    p_discount_reason,
    p_actor_id,
    p_idempotency_key,
    p_loyalty_reward_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consolidate_and_finalize_bill(
  UUID, INTEGER, TEXT, UUID, TEXT, UUID
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consolidate_and_finalize_bill(
  UUID, INTEGER, TEXT, UUID, TEXT, UUID
) TO authenticated, service_role;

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
  v_cycle_number INTEGER;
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

  INSERT INTO public.loyalty_redemptions (
    reward_id, loyalty_account_id, bill_id, cashier_id,
    discount_paise, idempotency_key
  )
  VALUES (
    v_reward.id,
    v_reward.loyalty_account_id,
    NEW.id,
    NEW.finalized_by,
    NEW.loyalty_discount_paise,
    'redeem_' || v_reward.id::TEXT || '_' || NEW.id::TEXT
  );

  UPDATE public.loyalty_rewards
  SET status = 'REDEEMED', redeemed_at = now()
  WHERE id = v_reward.id;
  UPDATE public.loyalty_cycles
  SET status = 'REDEEMED', redeemed_at = now()
  WHERE id = v_reward.cycle_id
    AND status = 'REWARD_UNLOCKED';

  SELECT COALESCE(MAX(cycle_number), 0) + 1
  INTO v_cycle_number
  FROM public.loyalty_cycles
  WHERE loyalty_account_id = v_reward.loyalty_account_id;
  INSERT INTO public.loyalty_cycles (
    loyalty_account_id, cycle_number, stamp_count, status
  )
  VALUES (v_reward.loyalty_account_id, v_cycle_number, 0, 'STARTED')
  RETURNING * INTO v_cycle;

  INSERT INTO public.loyalty_notifications (
    loyalty_account_id, notification_type, title, message
  )
  VALUES (
    v_reward.loyalty_account_id,
    'REWARD_REDEEMED',
    'Reward redeemed',
    'Your 50% RK Rewards discount was applied to your paid visit. A new six-visit cycle has started.'
  );
  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, after_state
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
      'new_cycle_id', v_cycle.id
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

CREATE OR REPLACE FUNCTION public.release_loyalty_reward_for_cancelled_bill()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('cancelled', 'credit_note_issued')
    AND OLD.status NOT IN ('cancelled', 'credit_note_issued')
    AND OLD.amount_paid_paise = 0
    AND NEW.loyalty_reward_id IS NOT NULL THEN
    UPDATE public.loyalty_rewards
    SET reserved_bill_id = NULL
    WHERE id = NEW.loyalty_reward_id
      AND reserved_bill_id = NEW.id
      AND status = 'UNLOCKED';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_release_loyalty_reward_for_cancelled_bill
  ON public.bills;
CREATE TRIGGER trg_release_loyalty_reward_for_cancelled_bill
  AFTER UPDATE OF status ON public.bills
  FOR EACH ROW
  WHEN (
    NEW.status IN ('cancelled', 'credit_note_issued')
    AND OLD.status IS DISTINCT FROM NEW.status
  )
  EXECUTE FUNCTION public.release_loyalty_reward_for_cancelled_bill();
