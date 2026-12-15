import { EMAIL_CODE_MINUTES } from "@gym/auth/tenant";
import { ActionForm, FormField, SubmitButton } from "@gym/ui";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { services } from "@/lib/services";
import { safeNext } from "@/lib/session";
import { AuthSplit } from "../_components/auth-split";
import { resendEmailCodeAction, verifyEmailCodeAction } from "../actions";

export const metadata: Metadata = { title: "Verify your email" };

export default async function VerifyEmailPage({
  searchParams,
}: PageProps<"/verify-email">) {
  const params = await searchParams;
  const email = typeof params.email === "string" ? params.email.trim() : "";
  const next = safeNext(params.next, "/onboarding");
  if (!email) redirect(`/sign-up?next=${encodeURIComponent(next)}`);
  // Owners setting up a gym see their progress; invited staff and members just verify.
  const ownerFlow = next === "/onboarding";

  return (
    <AuthSplit
      brand={services().brand}
      title="Verify your email"
      description={
        <>
          We&apos;ve emailed a 6-digit code to{" "}
          <strong className="font-semibold text-foreground">{email}</strong>. It
          expires in {EMAIL_CODE_MINUTES} minutes.
        </>
      }
      aside={{
        heading: "One code and you're in.",
        body: "The code proves this inbox is yours, so nobody else can open your gym's account.",
        ...(ownerFlow ? { step: 2 as const } : {}),
      }}
      footer={
        <div className="flex flex-col gap-2">
          {/* Same page for new and existing emails (no account enumeration); existing
              accounts get an email telling them to sign in instead of a code. */}
          <p>
            Already have an account? You won&apos;t get a code: we&apos;ve
            emailed you a sign-in link instead.{" "}
            <a
              className="font-medium text-primary underline"
              href={`/sign-in?next=${encodeURIComponent(next === "/onboarding" ? "/" : next)}`}
            >
              Sign in
            </a>
          </p>
          <p>
            Wrong email?{" "}
            <a
              className="font-medium text-primary underline"
              href={`/sign-up?next=${encodeURIComponent(next)}`}
            >
              Sign up again
            </a>
          </p>
        </div>
      }
    >
      <ActionForm
        action={verifyEmailCodeAction}
        className="flex flex-col gap-4"
      >
        <input type="hidden" name="email" value={email} />
        <input type="hidden" name="next" value={next} />
        <FormField
          label="6-digit code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          className="h-14 text-center font-mono text-2xl tracking-[0.5em]"
          autoFocus
          required
        />
        <SubmitButton className="w-full">Verify email</SubmitButton>
      </ActionForm>
      <ActionForm action={resendEmailCodeAction} className="mt-4">
        <input type="hidden" name="email" value={email} />
        <p className="mb-2 text-sm text-muted">
          No email? Check spam, or ask for a new code.
        </p>
        <SubmitButton variant="outline" className="w-full">
          Send a new code
        </SubmitButton>
      </ActionForm>
    </AuthSplit>
  );
}
