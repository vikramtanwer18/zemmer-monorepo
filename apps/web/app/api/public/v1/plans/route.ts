import { createLogger } from "@gym/core/logger";
import { listPublicPlans, type PublicPlans } from "@gym/core/saas-billing";
import { getEnv } from "@/env";
import { services } from "@/lib/services";

/**
 * GET /api/public/v1/plans — the SaaS price list for the marketing website (docs/API_DESIGN.md).
 * No auth; published data only. Cached for 5 minutes (browser/CDN) and 60 s in this process.
 * CORS only for PUBLIC_SITE_ORIGINS (server-side fetches need no CORS).
 */
export const dynamic = "force-dynamic";

const MEMO_MS = 60_000;
let memo: { at: number; body: PublicPlans } | null = null;
let log: ReturnType<typeof createLogger> | undefined;

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin");
  const allowed = getEnv().PUBLIC_SITE_ORIGINS;
  if (!origin || !allowed.includes(origin)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export async function GET(request: Request) {
  const cors = corsHeaders(request);
  try {
    if (!memo || Date.now() - memo.at > MEMO_MS)
      memo = { at: Date.now(), body: await listPublicPlans(services().db) };
    return Response.json(memo.body, {
      headers: {
        ...cors,
        "Cache-Control":
          "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
      },
    });
  } catch (err) {
    log ??= createLogger({ name: "public-plans", level: getEnv().LOG_LEVEL });
    log.error(
      { err: err instanceof Error ? err.message : String(err) },
      "public plans failed",
    );
    return Response.json(
      {
        error: {
          code: "INTERNAL",
          message: "The price list isn't available right now.",
        },
      },
      { status: 500, headers: { ...cors, "Cache-Control": "no-store" } },
    );
  }
}

/** CORS preflight (browsers send it only for non-simple requests; harmless otherwise). */
export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}
