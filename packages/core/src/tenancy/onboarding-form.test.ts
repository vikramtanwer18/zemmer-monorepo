import { describe, expect, it } from "vitest";
import { ownerOnboardingFormSchema } from "./schemas";

// The self-serve onboarding form asks five things; the rest is edited later in Settings.
describe("owner onboarding form", () => {
  const valid = {
    gymName: "Iron Temple",
    legalName: "Iron Temple Fitness LLP",
    stateCode: "08",
    branchCity: "Jaipur",
    branchName: "Vaishali Nagar",
  };

  it("accepts gym name, business name, state, city and branch", () => {
    expect(ownerOnboardingFormSchema.parse(valid)).toEqual(valid);
  });

  it("needs the city and the branch; the business name is optional", () => {
    const noCity = ownerOnboardingFormSchema.safeParse({
      ...valid,
      branchCity: " ",
    });
    expect(noCity.success).toBe(false);
    expect(noCity.error?.issues[0]?.message).toBe("Enter the city.");
    expect(
      ownerOnboardingFormSchema.safeParse({ ...valid, branchName: "" }).success,
    ).toBe(false);
    expect(
      ownerOnboardingFormSchema.parse({ ...valid, legalName: undefined })
        .legalName,
    ).toBeUndefined();
  });

  it("ignores fields the form doesn't ask for (timezone, currency stay default)", () => {
    const parsed = ownerOnboardingFormSchema.parse({
      ...valid,
      timezone: "Europe/London",
      currency: "USD",
    });
    expect(parsed).not.toHaveProperty("timezone");
    expect(parsed).not.toHaveProperty("currency");
  });
});
