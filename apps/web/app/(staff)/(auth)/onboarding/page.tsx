import { GST_STATES } from "@gym/core/gst";
import { ActionForm, FormField, SelectField, SubmitButton } from "@gym/ui";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { services } from "@/lib/services";
import { getSessionState } from "@/lib/session";
import { AuthSplit } from "../_components/auth-split";
import { onboardingAction } from "../actions";

export const metadata: Metadata = { title: "Set up your gym" };

const STATE_OPTIONS = Object.entries(GST_STATES)
  .map(([value, label]) => ({ value, label }))
  .sort((a, b) => a.label.localeCompare(b.label));

export default async function OnboardingPage() {
  const state = await getSessionState();
  if (state.kind === "anonymous" || state.kind === "deactivated")
    redirect("/sign-in?next=/onboarding");

  return (
    <AuthSplit
      brand={services().brand}
      title="Set up your gym"
      description="Five details and your free trial starts. Timezone, address, GST and the rest can wait for Settings."
      aside={{
        heading: "Set up your gym.",
        body: "Add more branches, plans and staff from the dashboard once you're in.",
        step: 3,
      }}
      footer={
        <a className="font-medium text-primary underline" href="/select-tenant">
          I was invited to an existing gym
        </a>
      }
    >
      <ActionForm action={onboardingAction} className="flex flex-col gap-4">
        <FormField
          label="Gym name"
          name="gymName"
          placeholder="What members call your gym"
          autoComplete="organization"
          required
        />
        <FormField
          label="Business name"
          name="legalName"
          hint="As on your GST or company registration. Leave blank if it's the gym name."
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            label="State"
            name="stateCode"
            options={STATE_OPTIONS}
            placeholder="Choose a state"
            required
          />
          <FormField
            label="City"
            name="branchCity"
            autoComplete="address-level2"
            required
          />
        </div>
        <FormField
          label="Branch name"
          name="branchName"
          placeholder="Main branch"
          hint="Your first location. Add more branches later."
          required
        />
        <SubmitButton className="mt-2 w-full">Start my free trial</SubmitButton>
      </ActionForm>
    </AuthSplit>
  );
}
