import "server-only";
import { timingSafeEqual } from "node:crypto";
import { isAppError } from "@gym/core/errors";
import { createLogger } from "@gym/core/logger";
import {
  redisDaySalt,
  type ReverseGeocode,
  type WebsiteIngestDeps,
} from "@gym/core/website";
import { nominatimGeocoder } from "@gym/integrations/geo";
import { getEnv } from "@/env";
import { services } from "@/lib/services";

let log: ReturnType<typeof createLogger> | undefined;

function keyMatches(header: string | null, key: string): boolean {
  const sent = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!sent) return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

let geocoder: { key: string; geocode: ReverseGeocode | undefined } | undefined;

/** One geocoder per process, so its one-request-a-second limit holds across requests. */
function websiteGeocoder(): ReverseGeocode | undefined {
  const env = getEnv();
  const key = `${env.WEBSITE_GEOCODER}|${env.APP_NAME}`;
  if (geocoder?.key !== key)
    geocoder = {
      key,
      geocode:
        env.WEBSITE_GEOCODER === "nominatim"
          ? nominatimGeocoder({
              // Nominatim's policy asks for an identifying User-Agent; no personal details.
              userAgent: `${env.APP_NAME}-Platform/1.0 (website visitor analytics)`,
            })
          : undefined,
    };
  return geocoder.geocode;
}

export function websiteDeps(): WebsiteIngestDeps & {
  geocode?: ReverseGeocode;
} {
  const s = services();
  return {
    db: s.db,
    daySalt: redisDaySalt(s.redis),
    geocode: websiteGeocoder(),
  };
}

/**
 * Requests from the marketing website's server (never from browsers): checked against
 * WEBSITE_INGEST_KEY, size-capped and parsed here; the handler validates with Zod in packages/core.
 * The body is never logged (it holds names, emails and phone numbers).
 */
export function websiteRoute<T>(
  name: string,
  handler: (body: unknown, request: Request) => Promise<T>,
  okStatus = 200,
) {
  return async function POST(request: Request) {
    const env = getEnv();
    log ??= createLogger({ name: "website-ingest", level: env.LOG_LEVEL });
    const key = env.WEBSITE_INGEST_KEY;
    if (!key)
      return Response.json(
        { error: "Website ingest is not set up." },
        { status: 503 },
      );
    if (!keyMatches(request.headers.get("authorization"), key)) {
      log.warn({ route: name }, "website ingest with a wrong key");
      return Response.json({ error: "Not allowed." }, { status: 401 });
    }
    const raw = await request.text();
    if (raw.length > 20_000)
      return Response.json({ error: "Too large." }, { status: 413 });
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return Response.json({ error: "Bad JSON." }, { status: 400 });
    }
    try {
      return Response.json(await handler(body, request), { status: okStatus });
    } catch (err) {
      if (isAppError(err)) {
        // Field names only: the values may be personal data.
        const fields =
          err.fields && typeof err.fields === "object"
            ? Object.keys(err.fields)
            : undefined;
        if (err.status >= 500)
          log.error({ route: name, code: err.code }, "website ingest failed");
        return Response.json(
          { error: err.message, code: err.code, fields },
          { status: err.status },
        );
      }
      log.error(
        {
          route: name,
          reason: err instanceof Error ? err.message : String(err),
        },
        "website ingest failed",
      );
      return Response.json(
        { error: "Couldn't save that. Try again." },
        { status: 500 },
      );
    }
  };
}
