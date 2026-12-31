/** A place name for a position. Every field may be missing (sea, desert, provider gaps). */
export type ReversePlace = {
  area: string | null;
  city: string | null;
  region: string | null;
  /** ISO 3166-1 alpha-2, upper case. */
  country: string | null;
  postcode: string | null;
};

export type ReverseGeocoder = (
  latitude: number,
  longitude: number,
) => Promise<ReversePlace | null>;

const ADDRESS_KEYS = [
  "neighbourhood",
  "suburb",
  "quarter",
  "village",
  "hamlet",
  "town",
  "city",
  "municipality",
  "county",
  "state_district",
  "state",
  "postcode",
  "country_code",
] as const;
type Address = Partial<Record<(typeof ADDRESS_KEYS)[number], string>>;

/** Keeps only string fields we know from the provider's answer (checked by hand, no schema lib). */
function readAddress(body: unknown): Address | null {
  if (typeof body !== "object" || body === null) return null;
  const raw = (body as { address?: unknown }).address;
  if (typeof raw !== "object" || raw === null) return null;
  const out: Address = {};
  for (const key of ADDRESS_KEYS) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim();
  }
  return out;
}

const clip = (v: string | undefined) => (v ? v.slice(0, 120) : null);

/**
 * OpenStreetMap Nominatim reverse geocoding. Its usage policy: an identifying User-Agent and at
 * most one request a second, so calls closer than 1.1 s apart are skipped (returns null) instead of
 * queued. Never throws: a failure or timeout returns null and the caller stores coordinates only.
 */
export function nominatimGeocoder(options: {
  baseUrl?: string;
  userAgent: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): ReverseGeocoder {
  const base = (
    options.baseUrl ?? "https://nominatim.openstreetmap.org"
  ).replace(/\/+$/, "");
  const doFetch = options.fetchImpl ?? fetch;
  let lastCall = 0;
  return async (latitude, longitude) => {
    const now = Date.now();
    if (now - lastCall < 1100) return null;
    lastCall = now;
    const url = `${base}/reverse?${new URLSearchParams({
      format: "jsonv2",
      lat: latitude.toFixed(5),
      lon: longitude.toFixed(5),
      zoom: "16",
      addressdetails: "1",
      "accept-language": "en",
    })}`;
    try {
      const response = await doFetch(url, {
        headers: {
          "user-agent": options.userAgent,
          accept: "application/json",
        },
        signal: AbortSignal.timeout(options.timeoutMs ?? 4000),
      });
      if (!response.ok) return null;
      const a = readAddress(await response.json());
      if (!a) return null;
      const country = a.country_code?.toUpperCase();
      return {
        area: clip(
          a.neighbourhood ?? a.suburb ?? a.quarter ?? a.village ?? a.hamlet,
        ),
        city: clip(
          a.city ?? a.town ?? a.municipality ?? a.county ?? a.state_district,
        ),
        region: clip(a.state),
        country: country && /^[A-Z]{2}$/.test(country) ? country : null,
        postcode: clip(a.postcode),
      };
    } catch {
      return null;
    }
  };
}
