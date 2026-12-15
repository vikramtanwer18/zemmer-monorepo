-- SaaS plans go live (product owner, 2026-11-28).
--
-- 1. Prices: Starter ₹499, Growth ₹799, Pro ₹999 a month (GST included); every 6 months 10% off,
--    yearly 20% off, exactly as before (monthly × 6 × 0.9 and monthly × 12 × 0.8). Features and
--    limits are unchanged. Razorpay plans are immutable, so the old provider plan ids are cleared:
--    new ones are created from the new amounts.
-- 2. provider_account_key: which Razorpay account (key id) created a provider plan or subscription.
--    Ids from another account or mode (the fake provider, test keys after going live) are never
--    reused: a new plan or checkout is created instead.

ALTER TABLE "platform"."saas_plan_price" ADD COLUMN "provider_account_key" TEXT;
ALTER TABLE "platform"."tenant_subscription" ADD COLUMN "provider_account_key" TEXT;

UPDATE "platform"."saas_plan" SET "price_monthly_minor" = CASE "code"
    WHEN 'starter' THEN 49900
    WHEN 'growth'  THEN 79900
    WHEN 'pro'     THEN 99900
  END
WHERE "code" IN ('starter', 'growth', 'pro');

UPDATE "platform"."saas_plan_price" AS pr
SET "amount_minor" = CASE p."code" || ':' || pr."cycle"::text
      WHEN 'starter:MONTHLY'     THEN 49900
      WHEN 'starter:HALF_YEARLY' THEN 269460
      WHEN 'starter:YEARLY'      THEN 479040
      WHEN 'growth:MONTHLY'      THEN 79900
      WHEN 'growth:HALF_YEARLY'  THEN 431460
      WHEN 'growth:YEARLY'       THEN 767040
      WHEN 'pro:MONTHLY'         THEN 99900
      WHEN 'pro:HALF_YEARLY'     THEN 539460
      WHEN 'pro:YEARLY'          THEN 959040
    END,
    "provider_plan_id" = NULL,
    "provider_account_key" = NULL
FROM "platform"."saas_plan" AS p
WHERE p."id" = pr."plan_id" AND p."code" IN ('starter', 'growth', 'pro');
