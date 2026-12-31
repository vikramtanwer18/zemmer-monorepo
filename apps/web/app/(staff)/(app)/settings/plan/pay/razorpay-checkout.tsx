"use client";

import { Alert, Button, LinkButton, PageHeader } from "@gym/ui";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

const CHECKOUT_SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
const BACK = "/settings/plan";

type RazorpayInstance = {
  open: () => void;
  on: (event: "payment.failed", cb: () => void) => void;
};
type RazorpayConstructor = new (
  options: Record<string, unknown>,
) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

function loadCheckout(): Promise<RazorpayConstructor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${CHECKOUT_SCRIPT}"]`,
    );
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () =>
      window.Razorpay
        ? resolve(window.Razorpay)
        : reject(new Error("no Razorpay")),
    );
    script.addEventListener("error", () => reject(new Error("blocked")));
    if (!existing) {
      script.src = CHECKOUT_SCRIPT;
      script.async = true;
      document.body.appendChild(script);
    }
  });
}

type State = "loading" | "open" | "closed" | "failed" | "paid";

/**
 * Opens Razorpay Checkout for the subscription. Paid: back to Plan & usage, which asks Razorpay for
 * the subscription's state (the browser callback itself never marks anything paid). Closed: the
 * owner can open it again or go back.
 */
export function RazorpayCheckout({
  keyId,
  subscriptionId,
  planName,
  prefill,
}: {
  keyId: string;
  subscriptionId: string;
  planName: string;
  prefill: { name: string; email: string };
}) {
  const router = useRouter();
  const [state, setState] = useState<State>("loading");
  const [paymentFailed, setPaymentFailed] = useState(false);
  const started = useRef(false);

  const open = useCallback(async () => {
    setState("loading");
    try {
      const Razorpay = await loadCheckout();
      const rzp = new Razorpay({
        key: keyId,
        subscription_id: subscriptionId,
        name: "Zemmer",
        description: `${planName} plan`,
        prefill,
        theme: { color: "#1f3f8a" },
        handler: () => {
          setState("paid");
          router.replace(
            `${BACK}?${new URLSearchParams({
              notice:
                "Payment received. Your plan turns active as soon as Razorpay confirms it (usually within a minute).",
            })}`,
          );
        },
        modal: {
          ondismiss: () => setState((s) => (s === "paid" ? s : "closed")),
          confirm_close: true,
        },
      });
      rzp.on("payment.failed", () => setPaymentFailed(true));
      rzp.open();
      setState("open");
    } catch {
      setState("failed");
    }
  }, [keyId, subscriptionId, planName, prefill, router]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void open();
  }, [open]);

  return (
    <>
      <PageHeader
        title={`Pay for ${planName}`}
        description="Payments are handled securely by Razorpay. Prices include GST."
      />
      <div className="flex max-w-xl flex-col gap-4">
        {state === "loading" && (
          <p className="text-sm text-muted" role="status">
            Opening Razorpay…
          </p>
        )}
        {state === "open" && (
          <p className="text-sm text-muted" role="status">
            Complete the payment in the Razorpay window.
          </p>
        )}
        {state === "paid" && (
          <p className="text-sm text-muted" role="status">
            Payment received. Taking you back to your plan…
          </p>
        )}
        {state === "failed" && (
          <Alert tone="danger">
            Razorpay couldn&apos;t be loaded. Check your connection (or an ad
            blocker) and try again.
          </Alert>
        )}
        {paymentFailed && state !== "paid" && (
          <Alert tone="warning">
            The payment didn&apos;t go through. Try again, or use another
            payment method.
          </Alert>
        )}
        {(state === "closed" || state === "failed") && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void open()}>
              Pay now
            </Button>
            <LinkButton href={BACK} variant="outline">
              Back to plans
            </LinkButton>
          </div>
        )}
      </div>
    </>
  );
}
