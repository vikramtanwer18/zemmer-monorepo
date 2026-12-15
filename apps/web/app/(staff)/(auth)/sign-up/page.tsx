import { ActionForm, FormField, SubmitButton } from "@gym/ui";
import type { Metadata } from "next";
import { services } from "@/lib/services";
import { safeNext } from "@/lib/session";
import { AuthSplit, type AuthAside } from "../_components/auth-split";
import { signUpAction } from "../actions";

export const metadata: Metadata = { title: "Create your account" };

const OWNER_ASIDE: AuthAside = {
  heading: "Run your gym from one desk.",
  points: [
    { text: "Members and renewals for every branch", plate: "blue" },
    { text: "GST bills, UPI payments and dues", plate: "red" },
    { text: "WhatsApp reminders before memberships end", plate: "yellow" },
    { text: "QR check-in at the front desk", plate: "green" },
  ],
  step: 1,
};

export default async function SignUpPage({
  searchParams,
}: PageProps<"/sign-up">) {
  const params = await searchParams;
  const next = safeNext(params.next, "/onboarding");
  const email = typeof params.email === "string" ? params.email : undefined;
  // People joining a gym as members arrive from the join link or the member app; invited staff
  // from their invitation.
  const asMember = next.startsWith("/join/") || next.startsWith("/m/");
  const invited = next.startsWith("/invite/");
  const ownerFlow = !asMember && !invited;

  return (
    <AuthSplit
      brand={services().brand}
      title="Create your account"
      description={
        asMember
          ? "Create an account to join your gym."
          : invited
            ? "Create an account to accept your invitation."
            : "Start a free trial for your gym. No card needed."
      }
      aside={
        ownerFlow
          ? OWNER_ASIDE
          : {
              heading: asMember
                ? "Your membership in your pocket."
                : "Your gym's front desk, on Zemmer.",
              body: asMember
                ? "Check in with a QR pass, book classes and see your plan."
                : "Your gym uses Zemmer for members, payments and check-ins.",
            }
      }
      footer={
        <>
          Already have an account?{" "}
          <a
            className="font-medium text-primary underline"
            href={`${asMember ? "/m/sign-in" : "/sign-in"}?next=${encodeURIComponent(next)}`}
          >
            Sign in
          </a>
        </>
      }
    >
      <ActionForm action={signUpAction} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next} />
        <FormField label="Your name" name="name" autoComplete="name" required />
        <FormField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={email}
          hint="We'll email you a 6-digit code to verify it."
          required
        />
        <FormField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters."
          required
        />
        <SubmitButton className="mt-2 w-full">Create account</SubmitButton>
      </ActionForm>
    </AuthSplit>
  );
}
