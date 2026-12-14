CREATE UNIQUE INDEX IF NOT EXISTS uq_loyalty_stamps_bill_id
  ON public.loyalty_stamps (bill_id);

CREATE OR REPLACE FUNCTION public.award_loyalty_stamp_after_payment(
  p_table_session_id UUID,
  p_order_id UUID,
  p_bill_id UUID,
  p_customer_user_id UUID,
  p_actor_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.profiles;
  v_bill public.bills;
  v_session public.table_sessions;
  v_order public.orders;
  v_existing public.loyalty_stamps;
  v_result JSONB;
  v_stamp_id UUID;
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

  SELECT * INTO v_bill
  FROM public.bills
  WHERE id = p_bill_id
  FOR UPDATE;
  IF NOT FOUND OR v_bill.table_session_id <> p_table_session_id THEN
    RAISE EXCEPTION 'Bill does not belong to this table session';
  END IF;
  IF v_bill.status <> 'paid'
    OR v_bill.outstanding_paise <> 0
    OR v_bill.amount_paid_paise < v_bill.grand_total_paise THEN
    RAISE EXCEPTION 'The bill must be fully paid before a stamp can be awarded';
  END IF;

  SELECT * INTO v_session
  FROM public.table_sessions
  WHERE id = p_table_session_id
  FOR UPDATE;
  IF NOT FOUND OR v_session.status <> 'settled' THEN
    RAISE EXCEPTION 'The table session must be settled before a stamp can be awarded';
  END IF;
  IF v_session.customer_user_id IS NULL
    OR v_session.customer_user_id <> p_customer_user_id THEN
    RAISE EXCEPTION 'Customer is not linked to this table session';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND table_session_id = p_table_session_id;
  IF NOT FOUND OR v_order.status <> 'COMPLETED' THEN
    RAISE EXCEPTION 'A completed order is required before a stamp can be awarded';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.bill_items
    WHERE bill_id = p_bill_id
      AND order_id = p_order_id
  ) THEN
    RAISE EXCEPTION 'The completed order is not included in this paid bill';
  END IF;

  SELECT * INTO v_existing
  FROM public.loyalty_stamps
  WHERE table_session_id = p_table_session_id
     OR bill_id = p_bill_id
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'already_processed', TRUE,
      'stamp_id', v_existing.id
    );
  END IF;

  v_result := public.award_loyalty_stamp(
    p_table_session_id,
    p_order_id,
    p_bill_id,
    p_customer_user_id,
    p_actor_id,
    'loyalty_' || p_table_session_id::TEXT
  );
  IF COALESCE((v_result ->> 'already_processed')::BOOLEAN, FALSE) THEN
    RETURN v_result;
  END IF;

  v_stamp_id := NULLIF(v_result ->> 'stamp_id', '')::UUID;
  IF v_stamp_id IS NULL THEN
    RAISE EXCEPTION 'Stamp award did not return a stamp record';
  END IF;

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
    'loyalty.stamp_awarded',
    'loyalty_stamps',
    v_stamp_id::TEXT,
    jsonb_build_object(
      'table_session_id', p_table_session_id,
      'bill_id', p_bill_id,
      'stamp_count', v_result ->> 'stamp_count',
      'reward_id', v_result ->> 'reward_id'
    )
  );

  INSERT INTO public.loyalty_notifications (
    loyalty_account_id,
    notification_type,
    title,
    message
  )
  SELECT
    stamp.loyalty_account_id,
    'STAMP_AWARDED_CONFIRMATION',
    'RK Rewards stamp earned',
    'You earned 1 RK Rewards stamp!'
  FROM public.loyalty_stamps AS stamp
  WHERE stamp.id = v_stamp_id;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.award_loyalty_stamp_after_payment(
  UUID, UUID, UUID, UUID, UUID
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.award_loyalty_stamp(
  UUID, UUID, UUID, UUID, UUID, TEXT
) FROM service_role;
GRANT EXECUTE ON FUNCTION public.award_loyalty_stamp_after_payment(
  UUID, UUID, UUID, UUID, UUID
) TO service_role;
