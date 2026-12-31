import { recordWebsiteVisit } from "@gym/core/website";
import { websiteDeps, websiteRoute } from "@/lib/website";

/** POST: one page view on the marketing website (bots are skipped). */
export const POST = websiteRoute("visits", (body) =>
  recordWebsiteVisit(websiteDeps(), body),
);
