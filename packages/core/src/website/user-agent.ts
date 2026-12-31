/**
 * Small user-agent reader for website analytics: device type, operating system and browser.
 * Good enough for "are people on phones or laptops, Windows or Android"; not a fingerprint.
 * Order matters below: Edge and Opera say "Chrome", Chrome says "Safari", iPadOS can say "Macintosh".
 */

export type DeviceType = "desktop" | "mobile" | "tablet" | "unknown";

export type UserAgentInfo = {
  deviceType: DeviceType;
  os: string | null;
  browser: string | null;
};

const BOT =
  /bot\b|bot\/|crawl|spider|slurp|facebookexternalhit|embedly|preview|headless|lighthouse|pagespeed|pingdom|uptime|monitor|curl\/|wget\/|python-requests|python-urllib|httpclient|axios\/|node-fetch|undici|go-http-client|java\/|okhttp|postman|insomnia|scrapy|phantomjs|selenium|playwright|puppeteer|whatsapp|telegrambot|discordbot|slackbot|vercel-screenshot|chrome-lighthouse/i;

/** True for crawlers, link previews, monitors and scripts: they are not people visiting. */
export function isBot(userAgent: string | null | undefined): boolean {
  if (!userAgent || userAgent.trim().length < 10) return true;
  return BOT.test(userAgent);
}

function osOf(ua: string): string | null {
  if (/windows phone/i.test(ua)) return "Windows Phone";
  if (/windows nt|windows/i.test(ua)) return "Windows";
  if (/android/i.test(ua)) return "Android";
  if (/iphone|ipod/i.test(ua)) return "iOS";
  if (/ipad/i.test(ua)) return "iPadOS";
  if (/cros/i.test(ua)) return "ChromeOS";
  if (/macintosh|mac os x/i.test(ua)) return "macOS";
  if (/linux|x11/i.test(ua)) return "Linux";
  return null;
}

function browserOf(ua: string): string | null {
  if (/edg(e|a|ios)?\//i.test(ua)) return "Edge";
  if (/opr\/|opera|opios/i.test(ua)) return "Opera";
  if (/samsungbrowser/i.test(ua)) return "Samsung Internet";
  if (/ucbrowser/i.test(ua)) return "UC Browser";
  if (/yabrowser/i.test(ua)) return "Yandex";
  if (/firefox|fxios/i.test(ua)) return "Firefox";
  if (/crios/i.test(ua)) return "Chrome";
  if (/chrome|chromium/i.test(ua)) return "Chrome";
  if (/safari/i.test(ua) && /version\//i.test(ua)) return "Safari";
  if (/safari/i.test(ua)) return "Safari";
  return null;
}

function deviceOf(ua: string, os: string | null): DeviceType {
  if (/ipad|tablet|kindle|silk|playbook/i.test(ua)) return "tablet";
  // Android phones say "Mobile"; Android tablets don't.
  if (os === "Android") return /mobile/i.test(ua) ? "mobile" : "tablet";
  if (/mobi|iphone|ipod|windows phone|opera mini/i.test(ua)) return "mobile";
  if (os === "Windows" || os === "macOS" || os === "Linux" || os === "ChromeOS")
    return "desktop";
  return "unknown";
}

export function parseUserAgent(
  userAgent: string | null | undefined,
): UserAgentInfo {
  const ua = (userAgent ?? "").slice(0, 500);
  if (!ua) return { deviceType: "unknown", os: null, browser: null };
  const os = osOf(ua);
  return { deviceType: deviceOf(ua, os), os, browser: browserOf(ua) };
}
