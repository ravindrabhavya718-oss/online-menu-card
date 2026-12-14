-- Google-authenticated loyalty account updates and access control.

ALTER TABLE public.loyalty_accounts
  ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';

DROP POLICY IF EXISTS "Staff reads loyalty settings" ON public.loyalty_settings;
DROP POLICY IF EXISTS "Staff reads loyalty accounts" ON public.loyalty_accounts;
DROP POLICY IF EXISTS "Staff reads loyalty cycles" ON public.loyalty_cycles;
DROP POLICY IF EXISTS "Staff reads loyalty stamps" ON public.loyalty_stamps;
DROP POLICY IF EXISTS "Staff reads loyalty rewards" ON public.loyalty_rewards;
DROP POLICY IF EXISTS "Staff reads loyalty redemptions" ON public.loyalty_redemptions;
DROP POLICY IF EXISTS "Staff reads loyalty adjustments" ON public.loyalty_adjustments;

CREATE POLICY "Staff reads loyalty settings"
  ON public.loyalty_settings FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager']));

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

CREATE OR REPLACE FUNCTION public.validate_loyalty_redemption_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.loyalty_rewards reward
    JOIN public.loyalty_accounts account
      ON account.id = reward.loyalty_account_id
    JOIN public.bills bill
      ON bill.id = NEW.bill_id
    JOIN public.table_sessions session
      ON session.id = bill.table_session_id
    WHERE reward.id = NEW.reward_id
      AND account.id = NEW.loyalty_account_id
      AND account.customer_user_id = session.customer_user_id
  ) THEN
    RAISE EXCEPTION 'Reward and bill must belong to the same authenticated customer';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS loyalty_redemption_customer_guard
  ON public.loyalty_redemptions;
CREATE TRIGGER loyalty_redemption_customer_guard
  BEFORE INSERT ON public.loyalty_redemptions
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_loyalty_redemption_owner();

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
