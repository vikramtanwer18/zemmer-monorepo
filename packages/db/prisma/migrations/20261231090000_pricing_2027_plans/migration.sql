-- New SaaS pricing and plan features (product owner, 2026-12-31: "Zemmer_Pricing_Plans new.docx").
--
-- Plans are versioned (see the SaasPlan model): this publishes a NEW version of starter, growth and pro
-- (latest version + 1, ACTIVE). Gyms already subscribed keep their current version, features and
-- Razorpay price. Only the newest ACTIVE version is sold, so new sign-ups, upgrades and the
-- marketing site get these. Razorpay plans are created from the new prices on the first checkout or
-- from Admin → Billing → Setup → "Create plans in Razorpay" (no provider plan ids here).
--
-- Prices include GST. Monthly / yearly from the document; every 6 months = monthly × 6 less 10%,
-- rounded down to the rupee (owner kept the 6-month cycle and left its price to the 10% rule).
--   starter ₹499 · ₹2,694 · ₹4,999     growth ₹799 · ₹4,314 · ₹7,999     pro ₹1,499 · ₹8,094 · ₹14,999
--
-- Limits follow the plan cards (owner's choice where the cards and the comparison table differ):
--   starter 1 branch, 150 members, 2 staff · growth 1 branch, 500 members, 5 staff, 2,000 WhatsApp,
--   50 AI questions · pro 10 branches, unlimited members and staff, 5,000 WhatsApp, 300 AI questions.
-- Expenses, POS and inventory (coming soon) are on Pro only (owner's choice).
-- The free trial now gives Growth (owner's choice); trial length stays as configured.

WITH spec ("code", "name", "description", "monthly", "half_yearly", "yearly") AS (
  VALUES
    ('starter', 'Starter', 'Everything you need to run your gym digitally.', 49900, 269400, 499900),
    ('growth', 'Growth', 'Grow your gym with AI-powered insights, intelligent automation and a powerful CRM.', 79900, 431400, 799900),
    ('pro', 'Pro', 'Manage multiple branches, unlimited members and your entire fitness business from one powerful platform.', 149900, 809400, 1499900)
),
new_plan AS (
  INSERT INTO "platform"."saas_plan"
    ("id", "code", "version", "name", "description", "status", "price_monthly_minor", "currency", "updated_at")
  SELECT gen_random_uuid(), s."code",
         COALESCE((SELECT max(p."version") FROM "platform"."saas_plan" p WHERE p."code" = s."code"), 0) + 1,
         s."name", s."description", 'ACTIVE', s."monthly", 'INR', now()
  FROM spec s
  RETURNING "id", "code", "version"
),
prices AS (
  INSERT INTO "platform"."saas_plan_price" ("id", "plan_id", "cycle", "amount_minor", "currency")
  SELECT gen_random_uuid(), np."id", c."cycle"::"platform"."BillingCycle",
         CASE c."cycle" WHEN 'MONTHLY' THEN s."monthly" WHEN 'HALF_YEARLY' THEN s."half_yearly" ELSE s."yearly" END,
         'INR'
  FROM new_plan np
  JOIN spec s ON s."code" = np."code"
  CROSS JOIN (VALUES ('MONTHLY'), ('HALF_YEARLY'), ('YEARLY')) AS c ("cycle")
  RETURNING "plan_id"
),
features ("code", "feature_key", "value") AS (
  VALUES
    -- Limits (QUOTA: a number, null = unlimited)
    ('starter', 'branches.max', '1'), ('growth', 'branches.max', '1'), ('pro', 'branches.max', '10'),
    ('starter', 'members.max', '150'), ('growth', 'members.max', '500'), ('pro', 'members.max', 'null'),
    ('starter', 'staff.max', '2'), ('growth', 'staff.max', '5'), ('pro', 'staff.max', 'null'),
    ('starter', 'whatsapp.monthly_messages', '0'), ('growth', 'whatsapp.monthly_messages', '2000'), ('pro', 'whatsapp.monthly_messages', '5000'),
    ('starter', 'ai.monthly_queries', '0'), ('growth', 'ai.monthly_queries', '50'), ('pro', 'ai.monthly_queries', '300'),
    -- Every plan
    ('starter', 'classes.enabled', 'true'), ('growth', 'classes.enabled', 'true'), ('pro', 'classes.enabled', 'true'),
    ('starter', 'online_payments.enabled', 'true'), ('growth', 'online_payments.enabled', 'true'), ('pro', 'online_payments.enabled', 'true'),
    -- Growth and Pro
    ('starter', 'ai.copilot', 'false'), ('growth', 'ai.copilot', 'true'), ('pro', 'ai.copilot', 'true'),
    ('starter', 'crm.enabled', 'false'), ('growth', 'crm.enabled', 'true'), ('pro', 'crm.enabled', 'true'),
    ('starter', 'whatsapp.enabled', 'false'), ('growth', 'whatsapp.enabled', 'true'), ('pro', 'whatsapp.enabled', 'true'),
    ('starter', 'automation.enabled', 'false'), ('growth', 'automation.enabled', 'true'), ('pro', 'automation.enabled', 'true'),
    ('starter', 'pt.enabled', 'false'), ('growth', 'pt.enabled', 'true'), ('pro', 'pt.enabled', 'true'),
    ('starter', 'workouts.enabled', 'false'), ('growth', 'workouts.enabled', 'true'), ('pro', 'workouts.enabled', 'true'),
    ('starter', 'nutrition.enabled', 'false'), ('growth', 'nutrition.enabled', 'true'), ('pro', 'nutrition.enabled', 'true'),
    ('starter', 'rewards.enabled', 'false'), ('growth', 'rewards.enabled', 'true'), ('pro', 'rewards.enabled', 'true'),
    ('starter', 'reports.advanced', 'false'), ('growth', 'reports.advanced', 'true'), ('pro', 'reports.advanced', 'true'),
    -- Pro only (coming soon)
    ('starter', 'expenses.enabled', 'false'), ('growth', 'expenses.enabled', 'false'), ('pro', 'expenses.enabled', 'true'),
    ('starter', 'pos.enabled', 'false'), ('growth', 'pos.enabled', 'false'), ('pro', 'pos.enabled', 'true'),
    ('starter', 'inventory.enabled', 'false'), ('growth', 'inventory.enabled', 'false'), ('pro', 'inventory.enabled', 'true'),
    -- Operational (not sold): unchanged
    ('starter', 'audit.retention_days', '365'), ('growth', 'audit.retention_days', '730'), ('pro', 'audit.retention_days', '1825')
),
plan_features AS (
  INSERT INTO "platform"."plan_feature" ("plan_id", "feature_key", "value")
  SELECT np."id", f."feature_key", f."value"::jsonb
  FROM new_plan np
  JOIN features f ON f."code" = np."code"
  RETURNING "plan_id"
)
INSERT INTO "platform"."platform_audit_log" ("id", "action", "entity_type", "entity_id", "after", "meta")
SELECT gen_random_uuid(), 'plan.published', 'SaasPlan', np."id",
       jsonb_build_object('plan', np."code" || '@' || np."version"),
       jsonb_build_object('source', 'migration 20261231090000_pricing_2027_plans',
                          'prices', (SELECT count(*) FROM prices p WHERE p."plan_id" = np."id"),
                          'features', (SELECT count(*) FROM plan_features pf WHERE pf."plan_id" = np."id"))
FROM new_plan np;

UPDATE "platform"."platform_setting"
SET "value" = '"growth"', "updated_at" = now()
WHERE "key" = 'trial.plan_code';
