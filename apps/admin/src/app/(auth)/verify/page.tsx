import { ActionForm, AuthCard, Button, FormField, SubmitButton } from "@gym/ui";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { services } from "@/lib/services";
import { getPlatformState, safeNext } from "@/lib/session";
import { sendOtpAction, signOutAction, verifyOtpAction } from "../actions";

export const metadata: Metadata = { title: "Enter your code" };

export default async function VerifyPage({
  searchParams,
}: PageProps<"/verify">) {
  const params = await searchParams;
  const state = await getPlatformState();
  if (state.kind === "anonymous") redirect("/sign-in");
  if (state.kind === "ready") redirect("/");

  // The code goes out as soon as this page opens (no "Email me a code" step); a reload doesn't
  // send another while the last one still works. "Resend code" below sends a fresh one.
  let sendProblem: string | null = null;
  try {
    const h = await headers();
    await services().otp.sendIfNone({
      sessionId: state.sessionId,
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
    <AuthCard
      brand={`${services().brand} Platform`}
      title="Check it's you"
      description={
        <>
          We&apos;ve emailed a 6-digit code to{" "}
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
        <input type="hidden" name="next" value={safeNext(params.next)} />
        <FormField
          label="6-digit code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
        />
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
    </AuthCard>
  );
}
