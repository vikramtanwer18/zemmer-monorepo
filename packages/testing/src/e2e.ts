/**
 * Helpers for Playwright tests: read the emails the app captured (EMAIL_PROVIDER=file writes one JSON
 * file per message to <repo>/.dev-mail; nothing is sent) and create fixtures directly in the
 * development database. Never used against real data.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Same folder as the app's file email provider: EMAIL_FILE_DIR, else <repo>/.dev-mail. */
export function mailDir(): string {
  if (process.env.EMAIL_FILE_DIR) return process.env.EMAIL_FILE_DIR;
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml")))
      return path.join(dir, ".dev-mail");
    const up = path.dirname(dir);
    if (up === dir) return path.join(process.cwd(), ".dev-mail");
    dir = up;
  }
}

type CapturedEmail = {
  to: string;
  subject: string;
  text: string;
  createdAt: string;
};

function captured(): CapturedEmail[] {
  const dir = mailDir();
  if (!existsSync(dir)) return [];
  const out: CapturedEmail[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      out.push(
        JSON.parse(readFileSync(path.join(dir, name), "utf8")) as CapturedEmail,
      );
    } catch {
      // a file still being written: picked up on the next poll
    }
  }
  return out;
}

/** Waits for the newest email to `to` (optionally matching the subject) and returns its text. */
export async function waitForEmail(
  to: string,
  options: { subject?: RegExp; after?: Date; timeoutMs?: number } = {},
): Promise<{ subject: string; text: string }> {
  const deadline = Date.now() + (options.timeoutMs ?? 15_000);
  const want = to.toLowerCase();
  while (Date.now() < deadline) {
    const match = captured()
      .filter(
        (m) =>
          m.to.toLowerCase() === want &&
          (!options.subject || options.subject.test(m.subject)) &&
          (!options.after || new Date(m.createdAt) >= options.after),
      )
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
    if (match) return { subject: match.subject, text: match.text };
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(
    `No email to ${to} within the timeout (is the server running with EMAIL_PROVIDER=file? folder: ${mailDir()})`,
  );
}

export function firstLink(text: string): string {
  const match = /https?:\/\/[^\s<>"]+/.exec(text);
  if (!match) throw new Error("No link in email");
  return match[0];
}

export function otpCode(text: string): string {
  const match = /\b(\d{6})\b/.exec(text);
  if (!match) throw new Error("No code in email");
  return match[1]!;
}

/** A unique, obviously-fake address for one test run. */
export function testEmail(label: string): string {
  return `${label}-${Date.now()}-${randomBytes(3).toString("hex")}@e2e.test`;
}

export function testPassword(): string {
  return `E2e-${randomBytes(12).toString("base64url")}`;
}

/**
 * Playwright global setup: clears the development Redis rate-limit counters, so repeated local
 * e2e runs (all from one IP) don't trip the sign-up and sign-in limits.
 */
export async function clearRateLimits(): Promise<void> {
  const { Redis } = await import("ioredis");
  const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379");
  try {
    for (const pattern of ["gym:rl:*"]) {
      let cursor = "0";
      do {
        const [next, keys] = await redis.scan(
          cursor,
          "MATCH",
          pattern,
          "COUNT",
          500,
        );
        cursor = next;
        if (keys.length) await redis.del(...keys);
      } while (cursor !== "0");
    }
  } finally {
    redis.disconnect();
  }
}
