import {
  ActionForm,
  Button,
  CheckboxField,
  FormField,
  SubmitButton,
} from "@gym/ui";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { services } from "@/lib/services";
import { getSessionState } from "@/lib/session";
import { sendOtpAction, signOutAction, verifyOtpAction } from "../actions";
import { AuthSplit } from "../_components/auth-split";

export const metadata: Metadata = { title: "Enter your code" };

export default async function VerifyPage() {
  const state = await getSessionState();
  if (state.kind === "anonymous" || state.kind === "deactivated")
    redirect("/sign-in");
  if (state.kind !== "mfa-required") redirect("/");

  // The code goes out as soon as this page opens (no "Email me a code" step); a reload doesn't
  // send another while the last one still works. "Resend code" below sends a fresh one.
  let sendProblem: string | null = null;
  try {
    const h = await headers();
    await services().otp.sendIfNone({
      sessionId: state.session.id,
      userId: state.user.id,
      email: state.user.email,
      ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    });
  } catch (err) {
    sendProblem =
      err instanceof Error
        ? err.message
        : "We couldn't send the code. Try Resend code.";
  }

  return (
    <AuthSplit
      brand={services().brand}
      title="Check it's you"
      description={
        <>
          {state.access.tenant.displayName} asks for a one-time code at sign-in.
          We&apos;ve emailed it to{" "}
          <strong className="text-foreground">{state.user.email}</strong>. It
          expires in 10 minutes.
        </>
      }
      footer={
        <form action={signOutAction}>
          <Button type="submit" variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
      }
    >
      {sendProblem && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {sendProblem}
        </p>
      )}
      <ActionForm action={verifyOtpAction} className="flex flex-col gap-4">
        <FormField
          label="6-digit code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
        />
        {state.trustedDeviceAllowed && (
          <CheckboxField
            name="trust"
            label="Trust this device for 30 days"
            hint="Only on a device you don't share."
          />
        )}
        <SubmitButton className="w-full">Verify</SubmitButton>
      </ActionForm>
      <ActionForm action={sendOtpAction} className="mt-4">
        <p className="mb-2 text-sm text-muted">
          Didn&apos;t get it? Check spam, or send a new code.
        </p>
        <SubmitButton variant="outline" className="w-full">
          Resend code
        </SubmitButton>
      </ActionForm>
    </AuthSplit>
  );
}
