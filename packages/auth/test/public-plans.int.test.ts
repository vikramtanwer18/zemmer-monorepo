import { listPublicPlans } from "@gym/core/saas-billing";
import { createPrismaClient, type PrismaClient } from "@gym/db";
import { createTestDatabase, type TestDatabase } from "@gym/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// GET /api/public/v1/plans: what the marketing website sees, read with the gym runtime role.

let db: TestDatabase;
let app: PrismaClient;
let owner: PrismaClient;

beforeAll(async () => {
  db = await createTestDatabase();
  app = createPrismaClient(db.appUrl);
  owner = createPrismaClient(db.ownerUrl);
}, 120_000);

afterAll(async () => {
  await app?.$disconnect();
  await owner?.$disconnect();
  await db?.drop();
});

describe("public price list", () => {
  it("lists the published plans with prices, savings and every plan feature (defaults merged)", async () => {
    const res = await listPublicPlans(app, new Date("2026-11-21T00:00:00Z"));
    expect(res.plans.map((p) => p.code)).toEqual(["starter", "growth", "pro"]); // cheapest first
    expect(res.taxInclusive).toBe(true);
    expect(res.trial).toEqual({ days: 14, planCode: "growth" });
    const growth = res.plans.find((p) => p.code === "growth")!;
    expect(
      growth.prices.map((p) => [p.cycle, p.amountMinor, p.savingsPercent]),
    ).toEqual([
      // 2026-12-31 prices: ₹799 a month, ₹4,314 for 6 months (10% off), ₹7,999 a year.
      ["MONTHLY", 79_900, 0],
      ["HALF_YEARLY", 431_400, 10],
      ["YEARLY", 799_900, 17],
    ]);
    expect(growth.prices[2]).toMatchObject({
      display: "₹7,999.00",
      monthlyEquivalentMinor: 66_658,
      monthlyEquivalentDisplay: "₹666.58",
    });
    expect(
      res.plans.map(
        (p) => p.prices.find((c) => c.cycle === "MONTHLY")!.amountMinor,
      ),
    ).toEqual([49_900, 79_900, 149_900]);
    const starter = res.plans.find((p) => p.code === "starter")!;
    const f = (key: string) => starter.features.find((x) => x.key === key);
    expect(f("members.max")).toMatchObject({
      type: "QUOTA",
      value: 150,
      display: "150",
      label: "Active members",
      status: "available",
    });
    expect(f("whatsapp.enabled")).toMatchObject({
      type: "BOOLEAN",
      value: false,
      display: "Not included",
    });
    expect(f("classes.enabled")).toMatchObject({
      value: true,
      display: "Included",
    });
    // Sold on plans but not built yet: never shown as working.
    const pro = res.plans.find((p) => p.code === "pro")!;
    expect(
      pro.features.find((x) => x.key === "expenses.enabled"),
    ).toMatchObject({
      value: true,
      status: "coming_soon",
      display: "Coming soon",
    });
    // Operational settings aren't marketing features.
    expect(f("audit.retention_days")).toBeUndefined();
    // Every plan lists the same features in the same order (easy comparison table).
    const keys = res.plans.map((p) => p.features.map((x) => x.key).join(","));
    expect(new Set(keys).size).toBe(1);
  });

  it("shows only the latest ACTIVE version, never drafts, retired plans or internal ids", async () => {
    const v1 = await owner.saasPlan.findFirstOrThrow({
      where: { code: "growth", status: "ACTIVE" },
      orderBy: { version: "desc" },
    });
    const v2 = await owner.saasPlan.create({
      data: {
        code: "growth",
        version: v1.version + 1,
        name: "Growth Plus",
        status: "ACTIVE",
        currency: "INR",
        priceMonthlyMinor: 349_900,
      },
    });
    await owner.saasPlanPrice.create({
      data: {
        planId: v2.id,
        cycle: "MONTHLY",
        amountMinor: 349_900,
        providerPlanId: "plan_SECRET123",
      },
    });
    await owner.saasPlanPrice.create({
      data: {
        planId: v2.id,
        cycle: "YEARLY",
        amountMinor: 3_000_000,
        active: false,
      },
    });
    await owner.saasPlan.create({
      data: {
        code: "enterprise",
        version: 1,
        name: "Enterprise (draft)",
        status: "DRAFT",
        currency: "INR",
      },
    });
    await owner.saasPlan.updateMany({
      where: { code: "pro" },
      data: { status: "RETIRED" },
    });

    const res = await listPublicPlans(app);
    expect(res.plans.map((p) => p.code)).toEqual(["starter", "growth"]);
    const growth = res.plans.find((p) => p.code === "growth")!;
    expect(growth.name).toBe("Growth Plus");
    expect(growth.prices.map((p) => p.cycle)).toEqual(["MONTHLY"]); // inactive yearly price hidden
    const json = JSON.stringify(res);
    for (const secret of [
      "plan_SECRET123",
      v1.id,
      v2.id,
      "providerPlanId",
      "tenant",
    ])
      expect(json).not.toContain(secret);
  });
});
