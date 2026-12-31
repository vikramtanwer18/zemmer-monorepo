import { hasPermission } from "@gym/core/authz";
import { isAppError } from "@gym/core/errors";
import { getMyRazorpayCheckout } from "@gym/core/saas-billing";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { NoAccess } from "@/components/no-access";
import { str } from "@/lib/format";
import { services } from "@/lib/services";
import { requireReady } from "@/lib/session";
import { RazorpayCheckout } from "./razorpay-checkout";

export const metadata: Metadata = { title: "Pay for your plan" };

/**
 * Razorpay Checkout for the gym's new subscription. After paying, the owner is sent back to Plan &
 * usage, which asks Razorpay for the subscription's state (nothing is marked paid here).
 */
export default async function PayPlanPage({
  searchParams,
}: PageProps<"/settings/plan/pay">) {
  const { ctx, user } = await requireReady("/settings/plan");
  if (!hasPermission(ctx, "subscription.manage")) return <NoAccess />;
  const sp = await searchParams;
  let checkout: Awaited<ReturnType<typeof getMyRazorpayCheckout>>;
  try {
    checkout = await getMyRazorpayCheckout(services().deps, ctx, {
      sid: str(sp.sid),
      key: str(sp.key),
    });
  } catch (err) {
    const message = isAppError(err)
      ? err.message
      : "This payment couldn't be opened. Pick your plan again.";
    redirect(`/settings/plan?${new URLSearchParams({ error: message })}`);
  }
  return (
    <RazorpayCheckout
      keyId={checkout.keyId}
      subscriptionId={checkout.subscriptionId}
      planName={checkout.planName}
      prefill={{ name: user.name, email: user.email }}
    />
  );
}
