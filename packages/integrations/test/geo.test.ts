import { describe, expect, it } from "vitest";
import { nominatimGeocoder } from "../src/geo";

const answer = {
  address: {
    suburb: "Ramganj",
    city: "Jaipur",
    state: "Rajasthan",
    postcode: "302001",
    country_code: "in",
    road: "ignored",
  },
};

describe("nominatim reverse geocoder", () => {
  it("maps the address, sends an identifying user agent, and skips calls closer than a second", async () => {
    const seen: { url: string; ua: string | null }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen.push({ url, ua: new Headers(init?.headers).get("user-agent") });
      return new Response(JSON.stringify(answer), { status: 200 });
    }) as typeof fetch;
    const geocode = nominatimGeocoder({
      userAgent: "Zemmer-Platform/1.0",
      fetchImpl,
    });
    expect(await geocode(26.924, 75.827)).toEqual({
      area: "Ramganj",
      city: "Jaipur",
      region: "Rajasthan",
      country: "IN",
      postcode: "302001",
    });
    expect(seen[0]!.url).toContain("lat=26.92400&lon=75.82700");
    expect(seen[0]!.ua).toBe("Zemmer-Platform/1.0");
    expect(await geocode(26.924, 75.827)).toBeNull(); // throttled
    expect(seen).toHaveLength(1);
  });

  it("returns null on errors, timeouts and odd answers instead of throwing", async () => {
    const failing = nominatimGeocoder({
      userAgent: "x",
      fetchImpl: (async () => {
        throw new Error("network down");
      }) as typeof fetch,
    });
    expect(await failing(1, 1)).toBeNull();
    const odd = nominatimGeocoder({
      userAgent: "x",
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({ error: "Unable to geocode" }),
        )) as typeof fetch,
    });
    expect(await odd(0, 0)).toBeNull();
  });
});
