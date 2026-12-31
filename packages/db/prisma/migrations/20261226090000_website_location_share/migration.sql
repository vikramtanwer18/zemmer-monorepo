-- Website visitors who allow the location prompt (product owner, 2026-12-26): their position, IP
-- address and the place name from reverse geocoding. Stored only after the visitor pressed "Allow"
-- on the website and in the browser's permission dialog. Platform data: gym_platform only.

-- CreateTable
CREATE TABLE "platform"."website_location_share" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "day" DATE NOT NULL,
    "visitor_hash" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "accuracy_m" INTEGER,
    "ip" TEXT,
    "area" TEXT,
    "city" TEXT,
    "region" TEXT,
    "country" TEXT,
    "postcode" TEXT,
    "device_type" TEXT NOT NULL,
    "os" TEXT,
    "browser" TEXT,

    CONSTRAINT "website_location_share_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "website_location_share_occurred_at_idx" ON "platform"."website_location_share"("occurred_at");

-- CreateIndex
CREATE INDEX "website_location_share_day_visitor_hash_idx" ON "platform"."website_location_share"("day", "visitor_hash");


ALTER TABLE "platform"."website_location_share" ADD CONSTRAINT website_location_share_values CHECK (
  latitude BETWEEN -90 AND 90
  AND longitude BETWEEN -180 AND 180
  AND (accuracy_m IS NULL OR accuracy_m >= 0)
  AND device_type IN ('desktop', 'mobile', 'tablet', 'unknown'));

ALTER TABLE "platform"."website_location_share" ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON "platform"."website_location_share" TO gym_platform USING (true) WITH CHECK (true);
