import { Prisma, type PrismaClient } from "@gym/db";
import { z } from "zod";
import { AppError } from "../errors";
import {
  recordPlatformAudit,
  requirePlatformPermission,
  type PlatformContext,
} from "../platform";
import { parseInput } from "../validation";
import { istDay } from "./ingest";

export const WEBSITE_LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "DEMO_BOOKED",
  "WON",
  "LOST",
  "SPAM",
] as const;
export type WebsiteLeadStatusValue = (typeof WEBSITE_LEAD_STATUSES)[number];

export const WEBSITE_LEAD_STATUS_LABELS: Record<
  WebsiteLeadStatusValue,
  string
> = {
  NEW: "New",
  CONTACTED: "Contacted",
  DEMO_BOOKED: "Demo booked",
  WON: "Signed up",
  LOST: "Not interested",
  SPAM: "Spam",
};

export const WEBSITE_LEAD_KINDS = ["DEMO", "CONTACT", "NOTIFY"] as const;
export const WEBSITE_LEAD_KIND_LABELS: Record<
  (typeof WEBSITE_LEAD_KINDS)[number],
  string
> = { DEMO: "Book a demo", CONTACT: "Contact", NOTIFY: "Notify me" };

/* ------------------------------------------------------------------ leads */

const listSchema = z.object({
  status: z.enum(WEBSITE_LEAD_STATUSES).optional().catch(undefined),
  kind: z.enum(WEBSITE_LEAD_KINDS).optional().catch(undefined),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .catch(undefined)
    .transform((v) => (v ? v : undefined)),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});

const PAGE_SIZE = 50;

export async function listWebsiteLeads(
  db: PrismaClient,
  ctx: PlatformContext,
  input: unknown,
) {
  requirePlatformPermission(ctx, "platform.website.view");
  const f = listSchema.parse(input ?? {});
  const where: Prisma.WebsiteLeadWhereInput = {
    ...(f.status ? { status: f.status } : {}),
    ...(f.kind ? { kind: f.kind } : {}),
    ...(f.q
      ? {
          OR: [
            { name: { contains: f.q, mode: "insensitive" } },
            { email: { contains: f.q, mode: "insensitive" } },
            { phone: { contains: f.q } },
            { gymName: { contains: f.q, mode: "insensitive" } },
            { gymCity: { contains: f.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [rows, total, byStatus] = await Promise.all([
    db.websiteLead.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
      skip: (f.page - 1) * PAGE_SIZE,
      select: {
        id: true,
        kind: true,
        status: true,
        interest: true,
        name: true,
        email: true,
        phone: true,
        gymName: true,
        gymCity: true,
        branches: true,
        approxMembers: true,
        utmSource: true,
        referrer: true,
        city: true,
        region: true,
        country: true,
        deviceType: true,
        createdAt: true,
      },
    }),
    db.websiteLead.count({ where }),
    db.websiteLead.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const counts = Object.fromEntries(
    WEBSITE_LEAD_STATUSES.map((s) => [
      s,
      byStatus.find((b) => b.status === s)?._count._all ?? 0,
    ]),
  ) as Record<WebsiteLeadStatusValue, number>;
  return {
    rows,
    total,
    page: f.page,
    pageSize: PAGE_SIZE,
    filters: f,
    counts,
  };
}

export async function getWebsiteLead(
  db: PrismaClient,
  ctx: PlatformContext,
  id: string,
) {
  requirePlatformPermission(ctx, "platform.website.view");
  const parsed = z.uuid().safeParse(id);
  const lead = parsed.success
    ? await db.websiteLead.findUnique({ where: { id: parsed.data } })
    : null;
  if (!lead)
    throw new AppError("NOT_FOUND", "That website lead doesn't exist.");
  // Other leads from the same email (repeat requests).
  const others = await db.websiteLead.findMany({
    where: { email: lead.email, id: { not: lead.id } },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { id: true, kind: true, status: true, createdAt: true },
  });
  return { lead, others };
}

const updateSchema = z.object({
  id: z.uuid(),
  status: z.enum(WEBSITE_LEAD_STATUSES, { error: "Choose a status." }),
  notes: z
    .string()
    .trim()
    .max(2000, "Keep notes under 2,000 characters.")
    .optional()
    .transform((v) => (v ? v : null)),
});

export async function updateWebsiteLead(
  db: PrismaClient,
  ctx: PlatformContext,
  input: unknown,
) {
  requirePlatformPermission(ctx, "platform.website.manage");
  const v = parseInput(updateSchema, input);
  return db.$transaction(async (tx) => {
    const before = await tx.websiteLead.findUnique({
      where: { id: v.id },
      select: { status: true, notes: true },
    });
    if (!before)
      throw new AppError("NOT_FOUND", "That website lead doesn't exist.");
    const statusChanged = before.status !== v.status;
    const updated = await tx.websiteLead.update({
      where: { id: v.id },
      data: {
        status: v.status,
        notes: v.notes,
        ...(statusChanged
          ? { statusChangedAt: new Date(), statusChangedBy: ctx.platformUserId }
          : {}),
      },
      select: { id: true, status: true },
    });
    await recordPlatformAudit(tx, ctx, {
      action: "website_lead.updated",
      entityType: "WebsiteLead",
      entityId: v.id,
      // Notes may hold personal details: the audit only records that they changed.
      before: { status: before.status },
      after: { status: v.status },
      meta: { notesChanged: before.notes !== v.notes },
    });
    return updated;
  });
}

/* ------------------------------------------------------------------ traffic */

export const TRAFFIC_RANGES = [7, 30, 90] as const;

const trafficSchema = z.object({
  days: z.coerce
    .number()
    .refine((d) => (TRAFFIC_RANGES as readonly number[]).includes(d))
    .catch(30)
    .default(30),
});

export type TrafficRow = { label: string; views: number; visitors: number };

/** Whitelisted breakdowns: the SQL expression for each, never user input. */
const DIMENSIONS = {
  countries: Prisma.sql`COALESCE(country, 'Unknown')`,
  cities: Prisma.sql`CASE WHEN city IS NULL THEN 'Unknown' ELSE city || COALESCE(', ' || region, '') || COALESCE(' (' || country || ')', '') END`,
  devices: Prisma.sql`device_type`,
  os: Prisma.sql`COALESCE(os, 'Other')`,
  browsers: Prisma.sql`COALESCE(browser, 'Other')`,
  sources: Prisma.sql`COALESCE(NULLIF(utm_source, ''), referrer_host, 'Direct / typed')`,
  pages: Prisma.sql`path`,
} as const;

type Dimension = keyof typeof DIMENSIONS;

async function breakdown(
  db: PrismaClient,
  dim: Dimension,
  fromDay: string,
  limit: number,
): Promise<TrafficRow[]> {
  const rows = await db.$queryRaw<
    { label: string; views: bigint; visitors: bigint }[]
  >`
    SELECT ${DIMENSIONS[dim]} AS label,
           count(*) AS views,
           count(DISTINCT (day, visitor_hash)) AS visitors
      FROM "platform"."website_visit"
     WHERE day >= ${fromDay}::date
     GROUP BY 1
     ORDER BY visitors DESC, views DESC, label
     LIMIT ${limit}`;
  return rows.map((r) => ({
    label: r.label,
    views: Number(r.views),
    visitors: Number(r.visitors),
  }));
}

const DAY_MS = 86_400_000;

/**
 * Website traffic for the last N India days (today included). "Visitors" are counted per day
 * (the hash changes daily), so a person who comes on 3 days counts 3 times.
 */
export async function websiteTraffic(
  db: PrismaClient,
  ctx: PlatformContext,
  input: unknown,
  now: Date = new Date(),
) {
  requirePlatformPermission(ctx, "platform.website.view");
  const { days } = trafficSchema.parse(input ?? {});
  const today = istDay(now);
  const fromDay = istDay(
    new Date(
      new Date(`${today}T00:00:00.000Z`).getTime() - (days - 1) * DAY_MS,
    ),
  );
  const from = new Date(`${fromDay}T00:00:00.000Z`);

  const daily = await db.$queryRaw<
    { day: Date; views: bigint; visitors: bigint }[]
  >`
    SELECT day, count(*) AS views, count(DISTINCT visitor_hash) AS visitors
      FROM "platform"."website_visit"
     WHERE day >= ${fromDay}::date
     GROUP BY day ORDER BY day`;
  const byDay = new Map(
    daily.map((d) => [
      d.day.toISOString().slice(0, 10),
      { views: Number(d.views), visitors: Number(d.visitors) },
    ]),
  );
  const series: { day: string; views: number; visitors: number }[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(from.getTime() + i * DAY_MS)
      .toISOString()
      .slice(0, 10);
    series.push({ day, ...(byDay.get(day) ?? { views: 0, visitors: 0 }) });
  }

  const [countries, cities, devices, os, browsers, sources, pages] =
    await Promise.all([
      breakdown(db, "countries", fromDay, 10),
      breakdown(db, "cities", fromDay, 10),
      breakdown(db, "devices", fromDay, 5),
      breakdown(db, "os", fromDay, 8),
      breakdown(db, "browsers", fromDay, 8),
      breakdown(db, "sources", fromDay, 10),
      breakdown(db, "pages", fromDay, 10),
    ]);

  // Leads use the same window, by created time in India.
  const leadsFrom = new Date(from.getTime() - 5.5 * 3_600_000);
  const [leads, recent, locations, locationCount] = await Promise.all([
    db.websiteLead.count({
      where: { createdAt: { gte: leadsFrom }, status: { not: "SPAM" } },
    }),
    db.websiteVisit.findMany({
      orderBy: { occurredAt: "desc" },
      take: 25,
      select: {
        id: true,
        occurredAt: true,
        path: true,
        country: true,
        region: true,
        city: true,
        deviceType: true,
        os: true,
        browser: true,
        referrerHost: true,
        utmSource: true,
      },
    }),
    db.websiteLocationShare.findMany({
      where: { day: { gte: from } },
      orderBy: { occurredAt: "desc" },
      take: 50,
      select: {
        id: true,
        occurredAt: true,
        path: true,
        latitude: true,
        longitude: true,
        accuracyM: true,
        ip: true,
        area: true,
        city: true,
        region: true,
        country: true,
        postcode: true,
        deviceType: true,
        os: true,
        browser: true,
      },
    }),
    db.websiteLocationShare.count({ where: { day: { gte: from } } }),
  ]);

  const views = series.reduce((s, d) => s + d.views, 0);
  const visitors = series.reduce((s, d) => s + d.visitors, 0);
  const todayRow = series.at(-1) ?? { views: 0, visitors: 0 };
  return {
    days,
    from: fromDay,
    to: today,
    totals: {
      views,
      visitors,
      today: todayRow.visitors,
      leads,
      pagesPerVisitor: visitors ? views / visitors : 0,
      leadRate: visitors ? leads / visitors : 0,
    },
    series,
    countries,
    cities,
    devices,
    os,
    browsers,
    sources,
    pages,
    recent,
    locations,
    locationCount,
  };
}
