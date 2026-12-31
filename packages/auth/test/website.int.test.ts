import type { PlatformContext } from "@gym/core/platform";
import {
  getWebsiteLead,
  listWebsiteLeads,
  recordWebsiteLead,
  recordWebsiteLocation,
  recordWebsiteVisit,
  updateWebsiteLead,
  websiteTraffic,
  type WebsiteIngestDeps,
} from "@gym/core/website";
import { createPrismaClient, type PrismaClient } from "@gym/db";
import { createTestDatabase, type TestDatabase } from "@gym/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformPermissionsFor } from "../src/permissions";

// Marketing-website leads and visits (2026-12-25): stored with the platform role, read in the console.

let db: TestDatabase;
let platform: PrismaClient;
let app: PrismaClient;
let superAdmin: PlatformContext;
let support: PlatformContext;
let deps: WebsiteIngestDeps;

const now = new Date("2026-12-25T06:00:00Z"); // 11:30 am in India
const salts = new Map<string, string>();

const CHROME_WIN =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const demoLead = {
  interest: "demo",
  name: "Rahul Mehta",
  phone: "+919820041234",
  email: "Rahul@IronHouse.test",
  gymName: "Iron House",
  city: "Pune",
  branches: "2-3",
  approxMembers: "300-1000",
  preferredSlot: "evening",
  message: "We use Excel today.",
  consent: { text: "I agree to be contacted.", at: "2026-12-25T05:59:00.000Z" },
  sourcePage: "/demo",
  utm: { source: "google", medium: "cpc", campaign: "launch" },
  landingPage: "/pricing",
  referrer: "https://www.google.com/",
  visitor: {
    userAgent: ANDROID,
    ip: "203.0.113.7",
    country: "IN",
    region: "MH",
    city: "Pune",
  },
};

beforeAll(async () => {
  db = await createTestDatabase();
  platform = createPrismaClient(db.platformUrl);
  app = createPrismaClient(db.appUrl);
  const admin = await platform.platformUser.create({
    data: { name: "Ops", email: "ops-web@platform.test", role: "SUPER_ADMIN" },
  });
  superAdmin = {
    platformUserId: admin.id,
    role: "SUPER_ADMIN",
    permissions: platformPermissionsFor("SUPER_ADMIN"),
  };
  support = {
    platformUserId: admin.id,
    role: "SUPPORT",
    permissions: platformPermissionsFor("SUPPORT"),
  };
  deps = {
    db: platform,
    now: () => now,
    daySalt: async (day) => {
      if (!salts.has(day)) salts.set(day, `salt-${day}-${salts.size}`);
      return salts.get(day)!;
    },
  };
}, 120_000);

afterAll(async () => {
  await platform?.$disconnect();
  await app?.$disconnect();
  await db?.drop();
});

describe("website leads", () => {
  it("stores a demo request with where it came from; a retried send doesn't make a second lead", async () => {
    const first = await recordWebsiteLead(
      deps,
      demoLead,
      "web-0b5d2c1e-retry-1",
    );
    const again = await recordWebsiteLead(
      deps,
      demoLead,
      "web-0b5d2c1e-retry-1",
    );
    expect(first.duplicate).toBe(false);
    expect(again).toEqual({ id: first.id, duplicate: true });

    const { lead } = await getWebsiteLead(platform, support, first.id);
    expect(lead).toMatchObject({
      kind: "DEMO",
      status: "NEW",
      email: "rahul@ironhouse.test",
      gymName: "Iron House",
      gymCity: "Pune",
      utmSource: "google",
      country: "IN",
      city: "Pune",
      deviceType: "mobile",
      os: "Android",
      browser: "Chrome",
    });
    // The IP is never stored anywhere on the lead.
    expect(JSON.stringify(lead)).not.toContain("203.0.113.7");
  });

  it("lists with search and status counts; only a Super Admin can change status, and it's audited", async () => {
    await recordWebsiteLead(deps, {
      ...demoLead,
      interest: "contact:support",
      name: "Asha",
      email: "asha@fitzone.test",
      gymName: undefined,
      message: "How do I add a branch?",
    });
    const all = await listWebsiteLeads(platform, support, {});
    expect(all.total).toBe(2);
    expect(all.counts.NEW).toBe(2);
    const found = await listWebsiteLeads(platform, support, { q: "iron" });
    expect(found.rows.map((r) => r.gymName)).toEqual(["Iron House"]);
    const contacts = await listWebsiteLeads(platform, support, {
      kind: "CONTACT",
    });
    expect(contacts.rows.map((r) => r.name)).toEqual(["Asha"]);

    const id = found.rows[0]!.id;
    await expect(
      updateWebsiteLead(platform, support, { id, status: "CONTACTED" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await updateWebsiteLead(platform, superAdmin, {
      id,
      status: "DEMO_BOOKED",
      notes: "Demo on Monday 5 pm",
    });
    const { lead } = await getWebsiteLead(platform, superAdmin, id);
    expect(lead).toMatchObject({
      status: "DEMO_BOOKED",
      notes: "Demo on Monday 5 pm",
    });
    expect(lead.statusChangedBy).toBe(superAdmin.platformUserId);
    const audit = await platform.platformAuditLog.findFirstOrThrow({
      where: { action: "website_lead.updated", entityId: id },
    });
    expect(audit.after).toEqual({ status: "DEMO_BOOKED" });
    expect(JSON.stringify(audit)).not.toContain("Monday"); // notes stay out of the audit log
  });

  it("refuses bad input and people without website access", async () => {
    await expect(
      recordWebsiteLead(deps, { ...demoLead, email: "not-an-email" }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const noAccess: PlatformContext = { ...support, permissions: new Set() };
    await expect(
      listWebsiteLeads(platform, noAccess, {}),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(websiteTraffic(platform, noAccess, {})).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("website visits", () => {
  it("counts visitors per day without storing IPs, skips bots, and breaks visits down", async () => {
    const visit = (ip: string, ua: string, path: string, extra = {}) =>
      recordWebsiteVisit(deps, {
        path,
        siteHost: "zemmer.in",
        visitor: {
          ip,
          userAgent: ua,
          country: "IN",
          region: "MH",
          city: "Mumbai",
        },
        ...extra,
      });
    await visit("198.51.100.1", CHROME_WIN, "/", {
      referrer: "https://www.google.com/search",
    });
    await visit("198.51.100.1", CHROME_WIN, "/pricing", {
      referrer: "https://zemmer.in/",
    });
    await visit("198.51.100.2", ANDROID, "/", { utm: { source: "instagram" } });
    expect(
      await visit(
        "198.51.100.3",
        "Mozilla/5.0 (compatible; Googlebot/2.1)",
        "/",
      ),
    ).toEqual({ recorded: false, reason: "bot" });

    const rows = await platform.websiteVisit.findMany();
    expect(rows).toHaveLength(3);
    expect(JSON.stringify(rows)).not.toContain("198.51.100");
    expect(new Set(rows.map((r) => r.visitorHash)).size).toBe(2);

    const t = await websiteTraffic(platform, support, { days: "7" }, now);
    expect(t.series).toHaveLength(7);
    expect(t.series.at(-1)).toEqual({
      day: "2026-12-25",
      views: 3,
      visitors: 2,
    });
    expect(t.totals).toMatchObject({
      views: 3,
      visitors: 2,
      today: 2,
      leads: 2,
    });
    expect(t.devices).toEqual([
      { label: "desktop", views: 2, visitors: 1 },
      { label: "mobile", views: 1, visitors: 1 },
    ]);
    expect(t.os.map((r) => r.label).sort()).toEqual(["Android", "Windows"]);
    expect(t.cities[0]).toMatchObject({
      label: "Mumbai, MH (IN)",
      visitors: 2,
    });
    // Own-site navigation is not a referral; utm wins over referrer.
    expect(
      Object.fromEntries(t.sources.map((s) => [s.label, s.views])),
    ).toEqual({
      "google.com": 1,
      "Direct / typed": 1,
      instagram: 1,
    });
    expect(t.pages[0]).toMatchObject({ label: "/", views: 2 });
  });

  it("the same person on another day gets a different visitor id", async () => {
    const tomorrow = { ...deps, now: () => new Date("2026-12-26T06:00:00Z") };
    await recordWebsiteVisit(tomorrow, {
      path: "/",
      visitor: { ip: "198.51.100.1", userAgent: CHROME_WIN },
    });
    const hashes = await platform.websiteVisit.findMany({
      where: { path: "/", deviceType: "desktop" },
      select: { visitorHash: true, day: true },
    });
    expect(new Set(hashes.map((h) => h.visitorHash)).size).toBe(2);
  });

  it("the gym runtime role can't read website data", async () => {
    await expect(app.websiteLead.count()).rejects.toThrow();
    await expect(app.websiteVisit.count()).rejects.toThrow();
    await expect(app.websiteLocationShare.count()).rejects.toThrow();
  });
});

describe("shared locations (visitor pressed Allow)", () => {
  const SAFARI_MAC =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
  const visitor = { ip: "198.51.100.200", userAgent: SAFARI_MAC };
  const calls: [number, number][] = [];
  const geocode = async (lat: number, lng: number) => {
    calls.push([lat, lng]);
    return {
      area: "Ramganj",
      city: "Jaipur",
      region: "Rajasthan",
      country: "IN",
      postcode: "302001",
    };
  };

  it("stores position (rounded), IP and place; fills that visitor's page views of the day", async () => {
    await recordWebsiteVisit(deps, { path: "/", visitor });
    const res = await recordWebsiteLocation(
      { ...deps, geocode },
      {
        path: "/",
        latitude: 26.923921,
        longitude: 75.826712,
        accuracy: 35.4,
        visitor,
      },
    );
    expect(res).toEqual({
      recorded: true,
      place: {
        area: "Ramganj",
        city: "Jaipur",
        region: "Rajasthan",
        country: "IN",
      },
    });
    expect(calls).toEqual([[26.924, 75.827]]); // only the rounded position leaves us
    const share = await platform.websiteLocationShare.findFirstOrThrow({
      where: { ip: "198.51.100.200" },
    });
    expect(share).toMatchObject({
      latitude: 26.924,
      longitude: 75.827,
      accuracyM: 35,
      postcode: "302001",
      deviceType: "desktop",
      os: "macOS",
      browser: "Safari",
    });

    // A page view later the same day gets the place too.
    await recordWebsiteVisit(deps, { path: "/pricing", visitor });
    const views = await platform.websiteVisit.findMany({
      where: { visitorHash: share.visitorHash },
      select: { path: true, city: true, country: true },
      orderBy: { occurredAt: "asc" },
    });
    expect(views.map((v) => [v.path, v.city, v.country])).toEqual([
      ["/", "Jaipur", "IN"],
      ["/pricing", "Jaipur", "IN"],
    ]);
    // Page views still never hold the IP.
    expect(
      JSON.stringify(await platform.websiteVisit.findMany()),
    ).not.toContain("198.51.100.200");

    const t = await websiteTraffic(platform, support, { days: "7" }, now);
    expect(t.locationCount).toBe(1);
    expect(t.locations[0]).toMatchObject({
      ip: "198.51.100.200",
      city: "Jaipur",
    });
  });

  it("works without a geocoder (coordinates only), refuses impossible positions, skips bots", async () => {
    const res = await recordWebsiteLocation(deps, {
      path: "/demo",
      latitude: 19.07609,
      longitude: 72.877426,
      visitor: { ip: "198.51.100.201", userAgent: SAFARI_MAC },
    });
    expect(res.place).toEqual({
      area: null,
      city: null,
      region: null,
      country: null,
    });
    await expect(
      recordWebsiteLocation(deps, {
        path: "/",
        latitude: 91,
        longitude: 0,
        visitor,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(
      await recordWebsiteLocation(deps, {
        path: "/",
        latitude: 1,
        longitude: 1,
        visitor: { userAgent: "Googlebot/2.1" },
      }),
    ).toEqual({ recorded: false, reason: "bot" });
  });
});
