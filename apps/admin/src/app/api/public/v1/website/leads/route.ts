import { recordWebsiteLead } from "@gym/core/website";
import { websiteDeps, websiteRoute } from "@/lib/website";

/** POST: a "Book a demo", contact or notify-me form from the marketing website. */
export const POST = websiteRoute(
  "leads",
  (body, request) =>
    recordWebsiteLead(
      websiteDeps(),
      body,
      request.headers.get("idempotency-key"),
    ),
  201,
);
