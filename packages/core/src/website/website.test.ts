import { describe, expect, it } from "vitest";
import {
  istDay,
  leadKindOf,
  websiteLeadSchema,
  websiteVisitSchema,
} from "./ingest";
import { isBot, parseUserAgent } from "./user-agent";

const UA = {
  windowsChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  androidPhone:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidSamsung:
    "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  androidTablet:
    "Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  ipad: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  linuxFirefox:
    "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  googlebot:
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  whatsapp: "WhatsApp/2.23.20.0",
  headless:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
};

describe("user agent → device, OS, browser", () => {
  it.each([
    ["windowsChrome", "desktop", "Windows", "Chrome"],
    ["windowsEdge", "desktop", "Windows", "Edge"],
    ["macSafari", "desktop", "macOS", "Safari"],
    ["iphone", "mobile", "iOS", "Safari"],
    ["iphoneChrome", "mobile", "iOS", "Chrome"],
    ["androidPhone", "mobile", "Android", "Chrome"],
    ["androidSamsung", "mobile", "Android", "Samsung Internet"],
    ["androidTablet", "tablet", "Android", "Chrome"],
    ["ipad", "tablet", "iPadOS", "Safari"],
    ["linuxFirefox", "desktop", "Linux", "Firefox"],
  ] as const)("%s", (key, deviceType, os, browser) => {
    expect(parseUserAgent(UA[key])).toEqual({ deviceType, os, browser });
  });

  it("an empty user agent is unknown", () => {
    expect(parseUserAgent(undefined)).toEqual({
      deviceType: "unknown",
      os: null,
      browser: null,
    });
  });

  it("crawlers, link previews, headless browsers and scripts are bots; people are not", () => {
    expect(isBot(UA.googlebot)).toBe(true);
    expect(isBot(UA.whatsapp)).toBe(true);
    expect(isBot(UA.headless)).toBe(true);
    expect(isBot("curl/8.4.0")).toBe(true);
    expect(isBot(undefined)).toBe(true);
    expect(isBot(UA.windowsChrome)).toBe(false);
    expect(isBot(UA.androidPhone)).toBe(false);
  });
});

describe("website ingest input", () => {
  it("visit: keeps the path only, decodes Vercel's city header, drops placeholder geo", () => {
    const v = websiteVisitSchema.parse({
      path: "/pricing?utm_source=google#plans",
      visitor: { country: "in", city: "New%20Delhi", region: "DL" },
    });
    expect(v.path).toBe("/pricing");
    expect(v.visitor).toMatchObject({
      country: "IN",
      city: "New Delhi",
      region: "DL",
    });
    expect(v.utm).toEqual({});
    const unknown = websiteVisitSchema.parse({
      path: "https://evil.example/x",
      visitor: { country: "XX", city: "-" },
    });
    expect(unknown.path).toBe("/");
    expect(unknown.visitor.country).toBeUndefined();
    expect(unknown.visitor.city).toBeUndefined();
  });

  it("lead: the website's interest codes map to a form kind", () => {
    expect(leadKindOf("demo")).toBe("DEMO");
    expect(leadKindOf("founding")).toBe("DEMO");
    expect(leadKindOf("contact:sales")).toBe("CONTACT");
    expect(leadKindOf("notify:member-app")).toBe("NOTIFY");
    expect(
      websiteLeadSchema.safeParse({
        interest: "anything",
        email: "a@b.test",
        consent: { text: "ok", at: "2026-12-25T10:00:00.000Z" },
        sourcePage: "/demo",
      }).success,
    ).toBe(false);
  });

  it("India day: 11:30 pm UTC is already the next day in India", () => {
    expect(istDay(new Date("2026-12-24T18:29:00Z"))).toBe("2026-12-24");
    expect(istDay(new Date("2026-12-24T18:31:00Z"))).toBe("2026-12-25");
  });
});
