import type { BadgeProps } from "@gym/ui";

export const STATUS_TONE: Record<string, NonNullable<BadgeProps["tone"]>> = {
  NEW: "info",
  CONTACTED: "warning",
  DEMO_BOOKED: "warning",
  WON: "success",
  LOST: "neutral",
  SPAM: "danger",
};

export const DEVICE_LABEL: Record<string, string> = {
  desktop: "Laptop / desktop",
  mobile: "Mobile",
  tablet: "Tablet",
  unknown: "Unknown",
};

const BRANCHES: Record<string, string> = {
  "1": "1 branch",
  "2-3": "2–3 branches",
  "4-10": "4–10 branches",
  "10+": "10+ branches",
};
const MEMBERS: Record<string, string> = {
  "under-100": "under 100 members",
  "100-300": "100–300 members",
  "300-1000": "300–1,000 members",
  "1000+": "1,000+ members",
};
const SLOTS: Record<string, string> = {
  morning: "Morning, 9 am–12 pm",
  afternoon: "Afternoon, 12–4 pm",
  evening: "Evening, 4–8 pm",
};

export const branchesText = (v: string | null) =>
  v ? (BRANCHES[v] ?? v) : null;
export const membersText = (v: string | null) => (v ? (MEMBERS[v] ?? v) : null);
export const slotText = (v: string | null) => (v ? (SLOTS[v] ?? v) : null);

const regionNames = new Intl.DisplayNames(["en-IN"], { type: "region" });

export function countryName(code: string | null): string | null {
  if (!code || !/^[A-Z]{2}$/.test(code)) return code;
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

export function placeText(v: {
  city: string | null;
  region: string | null;
  country: string | null;
}): string {
  const parts = [v.city, v.region, countryName(v.country)].filter(Boolean);
  return parts.length ? parts.join(", ") : "Unknown";
}

/** "Google", "instagram.com", "Direct" for the source column. */
export function sourceText(v: {
  utmSource: string | null;
  referrer?: string | null;
  referrerHost?: string | null;
}): string {
  if (v.utmSource) return v.utmSource;
  const host =
    v.referrerHost ??
    (() => {
      try {
        return v.referrer
          ? new URL(v.referrer).hostname.replace(/^www\./, "")
          : null;
      } catch {
        return null;
      }
    })();
  return host ?? "Direct";
}
