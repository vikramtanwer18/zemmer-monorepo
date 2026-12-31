-- Marketing website (zemmer.in): its own leads ("Book a demo", contact, notify me) and page views,
-- for the platform console (product owner, 2026-12-25). Platform data, not tenant data: only
-- gym_platform reads or writes it (default privileges grant the table; RLS below keeps gym_app out
-- even if a grant is ever added by mistake). Visits hold no IP address and no cookie id.

-- CreateEnum
CREATE TYPE "platform"."WebsiteLeadKind" AS ENUM ('DEMO', 'CONTACT', 'NOTIFY');

-- CreateEnum
CREATE TYPE "platform"."WebsiteLeadStatus" AS ENUM ('NEW', 'CONTACTED', 'DEMO_BOOKED', 'WON', 'LOST', 'SPAM');

-- CreateTable
CREATE TABLE "platform"."website_lead" (
    "id" UUID NOT NULL,
    "kind" "platform"."WebsiteLeadKind" NOT NULL,
    "status" "platform"."WebsiteLeadStatus" NOT NULL DEFAULT 'NEW',
    "interest" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "gym_name" TEXT,
    "gym_city" TEXT,
    "branches" TEXT,
    "approx_members" TEXT,
    "preferred_slot" TEXT,
    "topic" TEXT,
    "plan" TEXT,
    "message" TEXT,
    "consent_text" TEXT NOT NULL,
    "consent_at" TIMESTAMP(3) NOT NULL,
    "source_page" TEXT NOT NULL,
    "landing_page" TEXT,
    "referrer" TEXT,
    "utm_source" TEXT,
    "utm_medium" TEXT,
    "utm_campaign" TEXT,
    "utm_term" TEXT,
    "utm_content" TEXT,
    "country" TEXT,
    "region" TEXT,
    "city" TEXT,
    "device_type" TEXT,
    "os" TEXT,
    "browser" TEXT,
    "notes" TEXT,
    "idempotency_key" TEXT,
    "status_changed_at" TIMESTAMP(3),
    "status_changed_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "website_lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform"."website_visit" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "day" DATE NOT NULL,
    "visitor_hash" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "referrer_host" TEXT,
    "utm_source" TEXT,
    "utm_medium" TEXT,
    "utm_campaign" TEXT,
    "country" TEXT,
    "region" TEXT,
    "city" TEXT,
    "device_type" TEXT NOT NULL,
    "os" TEXT,
    "browser" TEXT,

    CONSTRAINT "website_visit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "website_lead_idempotency_key_key" ON "platform"."website_lead"("idempotency_key");

-- CreateIndex
CREATE INDEX "website_lead_created_at_idx" ON "platform"."website_lead"("created_at");

-- CreateIndex
CREATE INDEX "website_lead_status_created_at_idx" ON "platform"."website_lead"("status", "created_at");

-- CreateIndex
CREATE INDEX "website_lead_email_idx" ON "platform"."website_lead"("email");

-- CreateIndex
CREATE INDEX "website_visit_day_idx" ON "platform"."website_visit"("day");

-- CreateIndex
CREATE INDEX "website_visit_occurred_at_idx" ON "platform"."website_visit"("occurred_at");

-- CreateIndex
CREATE INDEX "website_visit_day_visitor_hash_idx" ON "platform"."website_visit"("day", "visitor_hash");


-- Value checks.
ALTER TABLE "platform"."website_visit" ADD CONSTRAINT website_visit_device_type
  CHECK (device_type IN ('desktop', 'mobile', 'tablet', 'unknown'));

-- Row-level security: the platform role only.
ALTER TABLE "platform"."website_lead" ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON "platform"."website_lead" TO gym_platform USING (true) WITH CHECK (true);
ALTER TABLE "platform"."website_visit" ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON "platform"."website_visit" TO gym_platform USING (true) WITH CHECK (true);
