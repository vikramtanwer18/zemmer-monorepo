import { recordWebsiteLocation } from "@gym/core/website";
import { websiteDeps, websiteRoute } from "@/lib/website";

/** POST: a location a website visitor agreed to share (with their IP address). */
export const POST = websiteRoute("locations", (body) =>
  recordWebsiteLocation(websiteDeps(), body),
);
