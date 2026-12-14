-- ============================================================================
-- Migration 0003: Transactional Database Functions, Immutability & Financial Guards
-- ============================================================================

-- 1. Enforce invoice immutability once finalized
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
       OR NEW.tax_rate_bps IS DISTINCT FROM OLD.tax_rate_bps
       OR NEW.tax_amount_paise IS DISTINCT FROM OLD.tax_amount_paise
       OR NEW.service_charge_paise IS DISTINCT FROM OLD.service_charge_paise
       OR NEW.grand_total_paise IS DISTINCT FROM OLD.grand_total_paise
    THEN
      RAISE EXCEPTION 'Finalized invoice % financial lines are immutable.', OLD.invoice_number;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_immutable_bill ON public.bills;
CREATE TRIGGER trg_guard_immutable_bill
  BEFORE UPDATE OR DELETE ON public.bills
  FOR EACH ROW EXECUTE FUNCTION public.guard_immutable_bill();

-- Prevent deleting or editing bill_items of an immutable bill
CREATE OR REPLACE FUNCTION public.guard_immutable_bill_items()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_immutable BOOLEAN;
BEGIN
  SELECT is_immutable INTO v_immutable FROM public.bills WHERE id = COALESCE(OLD.bill_id, NEW.bill_id);
  IF v_immutable = TRUE THEN
    RAISE EXCEPTION 'Line items of a finalized invoice cannot be modified or deleted.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_immutable_bill_items ON public.bill_items;
CREATE TRIGGER trg_guard_immutable_bill_items
  BEFORE UPDATE OR DELETE ON public.bill_items
  FOR EACH ROW EXECUTE FUNCTION public.guard_immutable_bill_items();

-- 2. Atomic Order Creation RPC (Server-side price calculation + idempotency)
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
DECLARE
  v_existing_order RECORD;
  v_session RECORD;
  v_order_id UUID;
  v_order_number TEXT;
  v_subtotal INTEGER := 0;
  v_item JSONB;
  v_menu_item RECORD;
  v_addon RECORD;
  v_addon_id UUID;
  v_addons_snapshot JSONB;
  v_addons_total INTEGER;
  v_line_total INTEGER;
  v_qty INTEGER;
  v_loc_names JSONB;
BEGIN
  -- Idempotency guard
  SELECT id, order_number, status, subtotal_paise
  INTO v_existing_order
  FROM public.orders
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'order_id', v_existing_order.id,
      'order_number', v_existing_order.order_number,
      'status', v_existing_order.status,
      'subtotal_paise', v_existing_order.subtotal_paise,
      'idempotent_replay', TRUE
    );
  END IF;

  -- Validate open session
  SELECT * INTO v_session
  FROM public.table_sessions
  WHERE id = p_table_session_id
  FOR UPDATE;

  IF NOT FOUND OR v_session.status NOT IN ('open', 'bill_requested') THEN
    RAISE EXCEPTION 'Table session is not active for ordering.';
  END IF;

  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order must contain at least one item.';
  END IF;

  v_order_number := 'ORD-' || to_char(now(), 'YYMMDD') || '-' || lpad(nextval('order_number_seq')::text, 4, '0');

  INSERT INTO public.orders (
    order_number, table_session_id, table_id, status, source,
    placed_by_staff_id, idempotency_key, special_instructions, subtotal_paise
  ) VALUES (
    v_order_number, p_table_session_id, v_session.table_id, 'NEW', p_source,
    p_placed_by_staff_id, p_idempotency_key, COALESCE(p_special_instructions, ''), 0
  )
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'quantity')::INTEGER, 0);
    IF v_qty <= 0 OR v_qty > 50 THEN
      RAISE EXCEPTION 'Invalid item quantity: %', v_qty;
    END IF;

    SELECT * INTO v_menu_item
    FROM public.menu_items
    WHERE id = (v_item->>'menu_item_id')::UUID
      AND is_archived = FALSE
      AND is_available = TRUE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Dish % is unavailable or archived.', v_item->>'menu_item_id';
    END IF;

    -- Fetch approved localized titles
    SELECT COALESCE(
      jsonb_object_agg(language_code, title),
      '{}'::jsonb
    ) INTO v_loc_names
    FROM public.menu_translations
    WHERE entity_type = 'menu_item'
      AND entity_id = v_menu_item.id
      AND translation_status = 'approved';

    -- Compute addons server-side
    v_addons_snapshot := '[]'::jsonb;
    v_addons_total := 0;

    IF v_item ? 'addon_ids' AND jsonb_typeof(v_item->'addon_ids') = 'array' THEN
      FOR v_addon_id IN SELECT (val::text)::UUID FROM jsonb_array_elements_text(v_item->'addon_ids') AS val
      LOOP
        SELECT a.*, COALESCE(t.title, 'Add-on') AS title_en
        INTO v_addon
        FROM public.menu_addons a
        LEFT JOIN public.menu_translations t
          ON t.entity_type = 'addon' AND t.entity_id = a.id AND t.language_code = 'en'
        WHERE a.id = v_addon_id AND a.menu_item_id = v_menu_item.id AND a.is_available = TRUE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Invalid or unavailable add-on %', v_addon_id;
        END IF;

        v_addons_total := v_addons_total + v_addon.price_paise;
        v_addons_snapshot := v_addons_snapshot || jsonb_build_object(
          'id', v_addon.id,
          'name', v_addon.title_en,
          'price_paise', v_addon.price_paise
        );
      END LOOP;
    END IF;

    v_line_total := (v_menu_item.price_paise + v_addons_total) * v_qty;
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO public.order_items (
      order_id, menu_item_id, kitchen_station_id,
      item_name_snapshot, item_name_localized_snapshot,
      unit_price_paise_snapshot, addons_snapshot, addons_total_paise,
      quantity, line_total_paise, special_instructions, kitchen_status
    ) VALUES (
      v_order_id, v_menu_item.id, v_menu_item.kitchen_station_id,
      COALESCE(v_loc_names->>'en', v_menu_item.sku), v_loc_names,
      v_menu_item.price_paise, v_addons_snapshot, v_addons_total,
      v_qty, v_line_total, COALESCE(v_item->>'special_instructions', ''), 'NEW'
    );
  END LOOP;

  UPDATE public.orders SET subtotal_paise = v_subtotal WHERE id = v_order_id;

  INSERT INTO public.kitchen_events (order_id, from_status, to_status, actor_id, notes)
  VALUES (v_order_id, NULL, 'NEW', p_placed_by_staff_id, 'Order placed via ' || p_source);

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_state)
  VALUES (
    p_placed_by_staff_id,
    CASE WHEN p_placed_by_staff_id IS NULL THEN 'customer_guest' ELSE 'staff' END,
    'order.created',
    'orders',
    v_order_id::text,
    jsonb_build_object('order_number', v_order_number, 'subtotal_paise', v_subtotal)
  );

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'status', 'NEW',
    'subtotal_paise', v_subtotal,
    'idempotent_replay', FALSE
  );
END;
$$;

-- 3. Atomic Consolidated Bill Finalization RPC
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
DECLARE
  v_existing RECORD;
  v_session RECORD;
  v_settings RECORD;
  v_bill_id UUID;
  v_invoice_number TEXT;
  v_subtotal INTEGER := 0;
  v_taxable INTEGER := 0;
  v_tax_amount INTEGER := 0;
  v_service_charge INTEGER := 0;
  v_grand_total INTEGER := 0;
  v_tax_breakdown JSONB := '[]'::jsonb;
  v_item RECORD;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, invoice_number, grand_total_paise, status
    INTO v_existing
    FROM public.bills
    WHERE idempotency_key = p_idempotency_key;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'bill_id', v_existing.id,
        'invoice_number', v_existing.invoice_number,
        'grand_total_paise', v_existing.grand_total_paise,
        'status', v_existing.status,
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

  -- Check if active bill already exists
  SELECT id, invoice_number, grand_total_paise, status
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
      'already_exists', TRUE
    );
  END IF;

  SELECT * INTO v_settings FROM public.restaurant_settings LIMIT 1;

  SELECT COALESCE(SUM(oi.line_total_paise), 0)
  INTO v_subtotal
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE o.table_session_id = p_table_session_id
    AND o.status <> 'CANCELLED'
    AND oi.kitchen_status <> 'CANCELLED';

  IF v_subtotal = 0 THEN
    RAISE EXCEPTION 'No billable items found for this table session.';
  END IF;

  IF p_discount_paise < 0 OR p_discount_paise > v_subtotal THEN
    RAISE EXCEPTION 'Discount exceeds subtotal or is negative.';
  END IF;

  v_taxable := v_subtotal - p_discount_paise;

  IF v_settings.service_charge_bps > 0 THEN
    v_service_charge := ((v_taxable::BIGINT * v_settings.service_charge_bps + 5000) / 10000)::INTEGER;
  END IF;

  IF v_settings.tax_enabled AND v_settings.tax_rate_bps > 0 THEN
    IF v_settings.tax_inclusive THEN
      v_tax_amount := ((v_taxable::BIGINT * v_settings.tax_rate_bps + ((10000 + v_settings.tax_rate_bps) / 2)) / (10000 + v_settings.tax_rate_bps))::INTEGER;
      v_grand_total := v_taxable + v_service_charge;
    ELSE
      v_tax_amount := (((v_taxable + v_service_charge)::BIGINT * v_settings.tax_rate_bps + 5000) / 10000)::INTEGER;
      v_grand_total := v_taxable + v_service_charge + v_tax_amount;
    END IF;
    v_tax_breakdown := jsonb_build_array(
      jsonb_build_object(
        'name', v_settings.tax_name,
        'rate_bps', v_settings.tax_rate_bps,
        'amount_paise', v_tax_amount,
        'inclusive', v_settings.tax_inclusive
      )
    );
  ELSE
    v_grand_total := v_taxable + v_service_charge;
  END IF;

  v_invoice_number := v_settings.invoice_prefix || '-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('invoice_number_seq')::text, 5, '0');

  INSERT INTO public.bills (
    invoice_number, table_session_id, table_id, status,
    restaurant_snapshot, subtotal_paise, discount_paise, discount_reason, discount_authorized_by,
    tax_rate_bps, tax_amount_paise, tax_breakdown, service_charge_paise,
    grand_total_paise, amount_paid_paise, outstanding_paise, is_immutable,
    idempotency_key, finalized_at, finalized_by
  ) VALUES (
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
      'currency_symbol', v_settings.currency_symbol
    ),
    v_subtotal, p_discount_paise, COALESCE(p_discount_reason, ''),
    CASE WHEN p_discount_paise > 0 THEN p_actor_id ELSE NULL END,
    CASE WHEN v_settings.tax_enabled THEN v_settings.tax_rate_bps ELSE 0 END,
    v_tax_amount, v_tax_breakdown, v_service_charge,
    v_grand_total, 0, v_grand_total, FALSE,
    COALESCE(p_idempotency_key, gen_random_uuid()::text), now(), p_actor_id
  )
  RETURNING id INTO v_bill_id;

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
    ) VALUES (
      v_bill_id, v_item.order_id, v_item.id, v_item.item_name_snapshot,
      v_item.quantity, v_item.unit_price_paise_snapshot, v_item.addons_total_paise, v_item.line_total_paise
    );
  END LOOP;

  -- Lock invoice as immutable now that bill_items are inserted
  UPDATE public.bills SET is_immutable = TRUE WHERE id = v_bill_id;

  UPDATE public.table_sessions
  SET status = 'bill_requested', bill_requested_at = COALESCE(bill_requested_at, now())
  WHERE id = p_table_session_id;

  UPDATE public.dining_tables
  SET occupancy_status = 'bill_requested'
  WHERE id = v_session.table_id;

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_state)
  VALUES (
    p_actor_id,
    'staff',
    'bill.finalized',
    'bills',
    v_bill_id::text,
    jsonb_build_object('invoice_number', v_invoice_number, 'grand_total_paise', v_grand_total)
  );

  RETURN jsonb_build_object(
    'bill_id', v_bill_id,
    'invoice_number', v_invoice_number,
    'grand_total_paise', v_grand_total,
    'status', 'finalized',
    'idempotent_replay', FALSE
  );
END;
$$;

-- 4. Atomic Payment Settlement RPC (Partial + Split payments supported)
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
DECLARE
  v_existing_payment RECORD;
  v_bill RECORD;
  v_payment_id UUID;
  v_new_paid INTEGER;
  v_new_outstanding INTEGER;
  v_new_status TEXT;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, status, amount_paise INTO v_existing_payment
    FROM public.payments WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('payment_id', v_existing_payment.id, 'status', v_existing_payment.status, 'idempotent_replay', TRUE);
    END IF;
  END IF;

  IF p_channel = 'online' AND p_signature_verified IS NOT TRUE THEN
    RAISE EXCEPTION 'Online payment cannot be captured without server-side signature verification.';
  END IF;

  SELECT * INTO v_bill FROM public.bills WHERE id = p_bill_id FOR UPDATE;
  IF NOT FOUND OR v_bill.status IN ('cancelled', 'credit_note_issued') THEN
    RAISE EXCEPTION 'Invoice is not payable.';
  END IF;

  IF p_amount_paise <= 0 OR p_amount_paise > v_bill.outstanding_paise THEN
    RAISE EXCEPTION 'Payment amount (%) exceeds outstanding balance (%).', p_amount_paise, v_bill.outstanding_paise;
  END IF;

  INSERT INTO public.payments (
    bill_id, table_session_id, channel, method, amount_paise,
    status, gateway_name, gateway_order_id, gateway_payment_id,
    gateway_signature_verified, cashier_id, idempotency_key, metadata, captured_at
  ) VALUES (
    p_bill_id, v_bill.table_session_id, p_channel, p_method, p_amount_paise,
    'captured', p_gateway_name, p_gateway_order_id, p_gateway_payment_id,
    p_signature_verified, p_cashier_id, COALESCE(p_idempotency_key, gen_random_uuid()::text), p_metadata, now()
  )
  RETURNING id INTO v_payment_id;

  v_new_paid := v_bill.amount_paid_paise + p_amount_paise;
  v_new_outstanding := v_bill.grand_total_paise - v_new_paid;
  v_new_status := CASE WHEN v_new_outstanding = 0 THEN 'paid' ELSE 'partially_paid' END;

  UPDATE public.bills
  SET amount_paid_paise = v_new_paid,
      outstanding_paise = v_new_outstanding,
      status = v_new_status
  WHERE id = p_bill_id;

  IF v_new_outstanding = 0 THEN
    UPDATE public.table_sessions SET status = 'settled' WHERE id = v_bill.table_session_id;
    UPDATE public.orders
    SET status = 'COMPLETED'
    WHERE table_session_id = v_bill.table_session_id AND status IN ('READY', 'SERVED', 'NEW', 'ACCEPTED', 'PREPARING');
  END IF;

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_state)
  VALUES (
    p_cashier_id,
    CASE WHEN p_cashier_id IS NULL THEN 'payment_gateway' ELSE 'cashier' END,
    'payment.captured',
    'payments',
    v_payment_id::text,
    jsonb_build_object('bill_id', p_bill_id, 'amount_paise', p_amount_paise, 'method', p_method, 'new_status', v_new_status)
  );

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'bill_status', v_new_status,
    'amount_paid_paise', v_new_paid,
    'outstanding_paise', v_new_outstanding,
    'idempotent_replay', FALSE
  );
END;
$$;
