import type { PrismaClient } from "@gym/db";
import { formatMoney, money } from "../money";
import { readPlatformSettings } from "../platform-settings";

/**
 * The public SaaS price list for the marketing website (GET /api/public/v1/plans).
 * Only published data: the latest ACTIVE version of each plan, its active prices, and every
 * plan-facing feature (plan value, else the catalogue default — the same rule as entitlements).
 * No internal ids, provider plan ids, drafts, retired plans or anything about gyms.
 */

/** Feature keys sold on plans but not built yet: shown as "coming soon", never as included. */
export const COMING_SOON_FEATURES: ReadonlySet<string> = new Set([
  "expenses.enabled",
  "pos.enabled",
  "inventory.enabled",
]);

const CYCLE_MONTHS = { MONTHLY: 1, HALF_YEARLY: 6, YEARLY: 12 } as const;
type Cycle = keyof typeof CYCLE_MONTHS;

export type PublicPlanFeature = {
  key: string;
  label: string;
  module: string;
  type: "BOOLEAN" | "QUOTA";
  /** BOOLEAN: true/false. QUOTA: a number, or null for unlimited. */
  value: boolean | number | null;
  display: string;
  status: "available" | "coming_soon";
};

export type PublicPlan = {
  code: string;
  name: string;
  description: string | null;
  currency: string;
  prices: {
    cycle: Cycle;
    months: number;
    amountMinor: number;
    display: string;
    /** The cycle price spread per month, rounded to the paisa. */
    monthlyEquivalentMinor: number;
    monthlyEquivalentDisplay: string;
    /** Saving against paying monthly for the same months, in whole percent (0 for monthly). */
    savingsPercent: number;
  }[];
  features: PublicPlanFeature[];
};

export type PublicPlans = {
  plans: PublicPlan[];
  /** Prices include GST (SaaS prices are GST-inclusive). */
  taxInclusive: true;
  trial: { days: number; planCode: string } | null;
  generatedAt: string;
};

type Db = Pick<PrismaClient, "saasPlan" | "feature" | "platformSetting">;

function featureDisplay(
  type: "BOOLEAN" | "QUOTA",
  value: boolean | number | null,
  comingSoon: boolean,
) {
  if (type === "BOOLEAN")
    return value === true
      ? comingSoon
        ? "Coming soon"
        : "Included"
      : "Not included";
  if (value === null) return "Unlimited";
  return Number(value).toLocaleString("en-IN");
}

export async function listPublicPlans(
  db: Db,
  now: Date = new Date(),
): Promise<PublicPlans> {
  const [rows, catalogue, settings] = await Promise.all([
    db.saasPlan.findMany({
      where: { status: "ACTIVE" },
      orderBy: [{ code: "asc" }, { version: "desc" }],
      include: { features: true, prices: { where: { active: true } } },
    }),
    db.feature.findMany({
      where: { type: { in: ["BOOLEAN", "QUOTA"] } },
      orderBy: [{ module: "asc" }, { key: "asc" }],
    }),
    readPlatformSettings(db),
  ]);

  // Latest ACTIVE version per plan code (older active versions keep existing subscribers only).
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.code)) latest.set(r.code, r);

  const plans: PublicPlan[] = [...latest.values()].map((plan) => {
    const values = new Map(plan.features.map((f) => [f.featureKey, f.value]));
    const monthly = plan.prices.find((p) => p.cycle === "MONTHLY");
    const monthlyMinor = monthly
      ? Number(monthly.amountMinor)
      : plan.priceMonthlyMinor !== null
        ? Number(plan.priceMonthlyMinor)
        : null;
    const prices = (
      plan.prices.length
        ? plan.prices.map((p) => ({
            cycle: p.cycle as Cycle,
            amountMinor: Number(p.amountMinor),
          }))
        : monthlyMinor !== null
          ? [{ cycle: "MONTHLY" as Cycle, amountMinor: monthlyMinor }]
          : []
    )
      .sort((a, b) => CYCLE_MONTHS[a.cycle] - CYCLE_MONTHS[b.cycle])
      .map(({ cycle, amountMinor }) => {
        const months = CYCLE_MONTHS[cycle];
        const perMonth = Math.round(amountMinor / months);
        const full = monthlyMinor !== null ? monthlyMinor * months : null;
        return {
          cycle,
          months,
          amountMinor,
          display: formatMoney(money(amountMinor, plan.currency)),
          monthlyEquivalentMinor: perMonth,
          monthlyEquivalentDisplay: formatMoney(money(perMonth, plan.currency)),
          savingsPercent:
            full && full > amountMinor
              ? Math.round(((full - amountMinor) / full) * 100)
              : 0,
        };
      });
    const features = catalogue.map((f): PublicPlanFeature => {
      const raw = values.has(f.key) ? values.get(f.key) : f.defaultValue;
      const type = f.type as "BOOLEAN" | "QUOTA";
      // Same fail-closed reading as entitlements: a malformed quota counts as 0.
      const value =
        type === "BOOLEAN"
          ? raw === true
          : raw === null
            ? null
            : typeof raw === "number" && Number.isFinite(raw)
              ? raw
              : 0;
      const comingSoon = COMING_SOON_FEATURES.has(f.key);
      return {
        key: f.key,
        label: f.description,
        module: f.module,
        type,
        value,
        display: featureDisplay(type, value, comingSoon),
        status: comingSoon ? "coming_soon" : "available",
      };
    });
    return {
      code: plan.code,
      name: plan.name,
      description: plan.description,
      currency: plan.currency,
      prices,
      features,
    };
  });

  plans.sort(
    (a, b) =>
      (a.prices[0]?.amountMinor ?? Number.MAX_SAFE_INTEGER) -
      (b.prices[0]?.amountMinor ?? Number.MAX_SAFE_INTEGER),
  );
  const trialDays = settings["trial.days"];
  return {
    plans,
    taxInclusive: true,
    trial:
      trialDays > 0
        ? { days: trialDays, planCode: settings["trial.plan_code"] }
        : null,
    generatedAt: now.toISOString(),
  };
}
