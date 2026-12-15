-- Several AI providers, one active (product owner, 2026-12-01). Platform admins keep OpenAI,
-- OpenRouter, … side by side, test each, and switch the active one without a pause in the Copilot.
-- The Copilot settings (on/off, per-gym rate, log retention) travel with the active provider.

ALTER TABLE "platform"."ai_provider" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT false;

-- The existing single provider becomes the active one.
UPDATE "platform"."ai_provider" SET "active" = true WHERE "id" = 'default';

-- Drop the one-row rule (id = 'default'); keep the value checks.
ALTER TABLE "platform"."ai_provider" DROP CONSTRAINT ai_provider_values;
ALTER TABLE "platform"."ai_provider" ADD CONSTRAINT ai_provider_values CHECK (
  base_url ~ '^https?://'
  AND timeout_ms BETWEEN 1000 AND 120000
  AND max_tokens BETWEEN 100 AND 8000
  AND log_retention_days BETWEEN 1 AND 365
  AND tenant_rate_per_minute BETWEEN 1 AND 120);

-- The gym runtime reads the active provider.
GRANT SELECT ("active") ON "platform"."ai_provider" TO gym_app;
