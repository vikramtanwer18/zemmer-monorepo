import {
  INTERNAL_PATHS,
  internalRefreshSchema,
  refreshTenantSubscription,
} from "@gym/core/saas-billing";
import { internalRoute } from "@/lib/internal";
import { services } from "@/lib/services";

// Gym app → admin app (signed): re-read one gym's Razorpay subscription now (owner opened Plan &
// usage, e.g. back from the payment page), without waiting for the webhook.
export const POST = internalRoute(
  INTERNAL_PATHS.refresh,
  internalRefreshSchema,
  async (input) => {
    await refreshTenantSubscription(services().billing, input.tenantId);
    return { ok: true as const };
  },
);
