import { createHmac, randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@gym/db";
import { z } from "zod";
import { parseInput } from "../validation";
import { isBot, parseUserAgent } from "./user-agent";

/**
 * What the marketing website (zemmer.in) sends, server to server, with WEBSITE_INGEST_KEY:
 * form leads and page views. The website reads the visitor's country/region/city from its host's
 * geo headers (Vercel `x-vercel-ip-*`, Cloudflare `cf-ip*`) and passes the browser's user agent.
 * The IP address is used only to make the daily visitor hash, then dropped: it is never stored.
 */

export type WebsiteIngestDeps = {
  db: PrismaClient;
  /** A random secret for one India calendar day ("2026-12-25"), forgotten after it. */
  daySalt: (day: string) => Promise<string>;
  now?: () => Date;
};

const IST = "Asia/Kolkata";

/** The India calendar day, "YYYY-MM-DD". */
export function istDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

/** Geo values from host headers. Cities arrive URL-encoded on Vercel ("New%20Delhi"). */
const place = z
  .string()
  .trim()
  .max(120)
  .optional()
  .transform((v) => {
    if (!v) return undefined;
    let decoded = v;
    try {
      decoded = decodeURIComponent(v);
    } catch {
      // keep as sent
    }
    decoded = decoded.slice(0, 80);
    return decoded && decoded !== "-" && decoded.toUpperCase() !== "XX"
      ? decoded
      : undefined;
  });

const visitorSchema = z.object({
  userAgent: text(500),
  /** Only for the daily hash; never stored. */
  ip: text(64),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) =>
      v && /^[A-Z]{2}$/.test(v) && v !== "XX" ? v : undefined,
    ),
  region: place,
  city: place,
});

const utmSchema = z
  .object({
    source: text(120),
    medium: text(120),
    campaign: text(120),
    term: text(120),
    content: text(120),
  })
  .prefault({});

const pathSchema = z
  .string()
  .trim()
  .max(500)
  .transform((v) => {
    const path = v.split(/[?#]/)[0] || "/";
    return path.startsWith("/") ? path.slice(0, 300) : "/";
  });

/* ------------------------------------------------------------------ visits */

export const websiteVisitSchema = z.object({
  path: pathSchema,
  referrer: text(500),
  /** The website's own host, so internal navigation isn't counted as a referral. */
  siteHost: text(200),
  utm: utmSchema,
  visitor: visitorSchema,
});
export type WebsiteVisitInput = z.input<typeof websiteVisitSchema>;

function referrerHostOf(
  referrer: string | undefined,
  siteHost: string | undefined,
): string | null {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, "");
    const own = siteHost
      ?.toLowerCase()
      .split(":")[0]
      ?.replace(/^www\./, "");
    if (!host || host === own) return null;
    return host.slice(0, 200);
  } catch {
    return null;
  }
}

async function visitorHash(
  deps: WebsiteIngestDeps,
  day: string,
  ip: string | undefined,
  userAgent: string | undefined,
): Promise<string> {
  const salt = await deps.daySalt(day);
  return createHmac("sha256", salt)
    .update(`${ip ?? ""}|${userAgent ?? ""}`)
    .digest("hex")
    .slice(0, 32);
}

export type RecordVisitResult = { recorded: boolean; reason?: "bot" };

/** Records one page view. Bots, crawlers and link previews are skipped. */
export async function recordWebsiteVisit(
  deps: WebsiteIngestDeps,
  input: unknown,
): Promise<RecordVisitResult> {
  const v = parseInput(websiteVisitSchema, input);
  if (isBot(v.visitor.userAgent)) return { recorded: false, reason: "bot" };
  const at = deps.now ? deps.now() : new Date();
  const day = istDay(at);
  const ua = parseUserAgent(v.visitor.userAgent);
  const dayDate = new Date(`${day}T00:00:00.000Z`);
  const hash = await visitorHash(deps, day, v.visitor.ip, v.visitor.userAgent);
  // No place from the host: use the location this visitor shared earlier today, if any.
  const shared =
    v.visitor.country || v.visitor.city
      ? null
      : await deps.db.websiteLocationShare.findFirst({
          where: { day: dayDate, visitorHash: hash },
          orderBy: { occurredAt: "desc" },
          select: { city: true, region: true, country: true },
        });
  await deps.db.websiteVisit.create({
    data: {
      occurredAt: at,
      day: dayDate,
      visitorHash: hash,
      path: v.path,
      referrerHost: referrerHostOf(v.referrer, v.siteHost),
      utmSource: v.utm.source ?? null,
      utmMedium: v.utm.medium ?? null,
      utmCampaign: v.utm.campaign ?? null,
      country: v.visitor.country ?? shared?.country ?? null,
      region: v.visitor.region ?? shared?.region ?? null,
      city: v.visitor.city ?? shared?.city ?? null,
      deviceType: ua.deviceType,
      os: ua.os,
      browser: ua.browser,
    },
  });
  return { recorded: true };
}

/* ------------------------------------------------------------------ leads */

const INTEREST =
  /^(demo|founding|chain|contact:(sales|support)|notify:[a-z-]{2,40})$/;

/** The website's lead payload (zemmer-webapp lib/leads/schema.ts) plus where the visitor was. */
export const websiteLeadSchema = z.object({
  interest: z.string().regex(INTEREST, "Unknown interest."),
  name: text(120),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email()),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{7,20}$/)
    .optional(),
  gymName: text(160),
  city: text(120),
  branches: text(40),
  approxMembers: text(40),
  preferredSlot: text(60),
  topic: text(40),
  plan: text(60),
  message: text(2000),
  consent: z.object({
    text: z.string().trim().min(1).max(1000),
    at: z.iso.datetime({ offset: true }),
  }),
  sourcePage: pathSchema,
  utm: utmSchema,
  landingPage: text(300),
  referrer: text(500),
  visitor: visitorSchema.prefault({}),
});
export type WebsiteLeadInput = z.input<typeof websiteLeadSchema>;

export function leadKindOf(interest: string): "DEMO" | "CONTACT" | "NOTIFY" {
  if (interest.startsWith("contact:")) return "CONTACT";
  if (interest.startsWith("notify:")) return "NOTIFY";
  return "DEMO";
}

export type RecordLeadResult = { id: string; duplicate: boolean };

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: string }).code === "P2002"
  );
}

/**
 * Stores a website lead. `idempotencyKey` (the website's `idempotency-key` header) makes a retried
 * send return the first lead instead of creating a second one.
 */
export async function recordWebsiteLead(
  deps: Pick<WebsiteIngestDeps, "db">,
  input: unknown,
  idempotencyKey?: string | null,
): Promise<RecordLeadResult> {
  const lead = parseInput(websiteLeadSchema, input);
  const key =
    idempotencyKey && /^[A-Za-z0-9_.:-]{8,120}$/.test(idempotencyKey)
      ? idempotencyKey
      : null;
  if (key) {
    const existing = await deps.db.websiteLead.findUnique({
      where: { idempotencyKey: key },
      select: { id: true },
    });
    if (existing) return { id: existing.id, duplicate: true };
  }
  const ua = parseUserAgent(lead.visitor.userAgent);
  const data: Prisma.WebsiteLeadCreateInput = {
    kind: leadKindOf(lead.interest),
    interest: lead.interest,
    name: lead.name ?? null,
    email: lead.email,
    phone: lead.phone ?? null,
    gymName: lead.gymName ?? null,
    gymCity: lead.city ?? null,
    branches: lead.branches ?? null,
    approxMembers: lead.approxMembers ?? null,
    preferredSlot: lead.preferredSlot ?? null,
    topic: lead.topic ?? null,
    plan: lead.plan ?? null,
    message: lead.message ?? null,
    consentText: lead.consent.text,
    consentAt: new Date(lead.consent.at),
    sourcePage: lead.sourcePage,
    landingPage: lead.landingPage ?? null,
    referrer: lead.referrer ?? null,
    utmSource: lead.utm.source ?? null,
    utmMedium: lead.utm.medium ?? null,
    utmCampaign: lead.utm.campaign ?? null,
    utmTerm: lead.utm.term ?? null,
    utmContent: lead.utm.content ?? null,
    country: lead.visitor.country ?? null,
    region: lead.visitor.region ?? null,
    city: lead.visitor.city ?? null,
    deviceType: lead.visitor.userAgent ? ua.deviceType : null,
    os: ua.os,
    browser: ua.browser,
    idempotencyKey: key,
  };
  try {
    const created = await deps.db.websiteLead.create({
      data,
      select: { id: true },
    });
    return { id: created.id, duplicate: false };
  } catch (err) {
    // Two sends with the same key at the same moment: the second one finds the first.
    if (key && isUniqueViolation(err)) {
      const existing = await deps.db.websiteLead.findUniqueOrThrow({
        where: { idempotencyKey: key },
        select: { id: true },
      });
      return { id: existing.id, duplicate: true };
    }
    throw err;
  }
}

/* ------------------------------------------------------------------ shared location */

/** A place name for coordinates (packages/integrations/geo); null when off, failed or throttled. */
export type ReverseGeocode = (
  latitude: number,
  longitude: number,
) => Promise<{
  area: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  postcode: string | null;
} | null>;

export const websiteLocationSchema = z.object({
  path: pathSchema,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(1_000_000).optional(),
  visitor: visitorSchema,
});
export type WebsiteLocationInput = z.input<typeof websiteLocationSchema>;

export type RecordLocationResult = {
  recorded: boolean;
  reason?: "bot";
  place?: {
    area: string | null;
    city: string | null;
    region: string | null;
    country: string | null;
  };
};

/** Coordinates to 3 decimals: about 100 m, enough for "which area", not a doorstep. */
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Stores a location the visitor agreed to share (website prompt + browser permission), with their
 * IP address and, when the geocoder answers, the place name. That day's page views from the same
 * visitor that have no place yet get this one, so the country/city totals include them.
 */
export async function recordWebsiteLocation(
  deps: WebsiteIngestDeps & { geocode?: ReverseGeocode },
  input: unknown,
): Promise<RecordLocationResult> {
  const v = parseInput(websiteLocationSchema, input);
  if (isBot(v.visitor.userAgent)) return { recorded: false, reason: "bot" };
  const at = deps.now ? deps.now() : new Date();
  const day = istDay(at);
  const latitude = round3(v.latitude);
  const longitude = round3(v.longitude);
  const ua = parseUserAgent(v.visitor.userAgent);
  const hash = await visitorHash(deps, day, v.visitor.ip, v.visitor.userAgent);
  const found = deps.geocode ? await deps.geocode(latitude, longitude) : null;
  const place = {
    area: found?.area ?? null,
    city: found?.city ?? v.visitor.city ?? null,
    region: found?.region ?? v.visitor.region ?? null,
    country: found?.country ?? v.visitor.country ?? null,
  };
  const dayDate = new Date(`${day}T00:00:00.000Z`);
  await deps.db.$transaction([
    deps.db.websiteLocationShare.create({
      data: {
        occurredAt: at,
        day: dayDate,
        visitorHash: hash,
        path: v.path,
        latitude,
        longitude,
        accuracyM: v.accuracy === undefined ? null : Math.round(v.accuracy),
        ip: v.visitor.ip ?? null,
        ...place,
        postcode: found?.postcode ?? null,
        deviceType: ua.deviceType,
        os: ua.os,
        browser: ua.browser,
      },
    }),
    deps.db.websiteVisit.updateMany({
      where: { day: dayDate, visitorHash: hash, country: null, city: null },
      data: { country: place.country, region: place.region, city: place.city },
    }),
  ]);
  return { recorded: true, place };
}

/* ------------------------------------------------------------------ day salt */

type SaltStore = {
  set(
    key: string,
    value: string,
    mode: "EX",
    seconds: number,
    flag: "NX",
  ): Promise<unknown>;
  get(key: string): Promise<string | null>;
};

/**
 * Daily salts in Redis: created on the first visit of the day, gone two days later. Once a
 * salt is gone, nobody (not even us) can link that day's hashes to an IP address.
 */
export function redisDaySalt(
  redis: SaltStore,
): (day: string) => Promise<string> {
  return async (day) => {
    const key = `gym:website:salt:${day}`;
    await redis.set(
      key,
      randomBytes(32).toString("hex"),
      "EX",
      2 * 86_400,
      "NX",
    );
    const salt = await redis.get(key);
    if (!salt) throw new Error("website visitor salt missing");
    return salt;
  };
}
