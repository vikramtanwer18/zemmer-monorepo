import { createRedisConnection } from "@gym/core/jobs";
import { createPrismaClient, type PrismaClient } from "@gym/db";
import { MemoryEmailSender } from "@gym/integrations/email";
import { createTestDatabase, type TestDatabase } from "@gym/testing";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createPlatformAuth,
  resolvePlatformSession,
  upsertPlatformUser,
} from "../src/platform";
import { RATE_LIMITS, RateLimiter } from "../src/rate-limit";
import {
  createTenantAuth,
  resolveTenantSession,
  sendEmailCode,
  upsertPasswordUser,
  verifyEmailWithCode,
} from "../src/tenant";

// Redis logical database 15, so development data is never touched.
function testRedisUrl(): string {
  const url = new URL(process.env.REDIS_URL ?? "redis://localhost:6379");
  url.pathname = "/15";
  return url.toString();
}

const TENANT_SECRET = "test-tenant-secret-0123456789abcdefghij";
const PLATFORM_SECRET = "test-platform-secret-0123456789abcdefgh";
const PASSWORD = "correct-horse-battery";

let db: TestDatabase;
let app: PrismaClient;
let platform: PrismaClient;
let redis: Redis;
const email = new MemoryEmailSender();

let tenantAuth: ReturnType<typeof createTenantAuth>;
let platformAuth: ReturnType<typeof createPlatformAuth>;

function headersFrom(ip: string, cookie?: string) {
  const h = new Headers({ "x-forwarded-for": ip, "user-agent": "vitest" });
  if (cookie) h.set("cookie", cookie);
  return h;
}

/** Turns Set-Cookie response headers into a Cookie request header. */
function cookieFrom(headers: Headers): string {
  return headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

beforeAll(async () => {
  db = await createTestDatabase();
  app = createPrismaClient(db.appUrl);
  platform = createPrismaClient(db.platformUrl);
  redis = createRedisConnection(testRedisUrl());
  await redis.flushdb();
  tenantAuth = createTenantAuth({
    db: app,
    secret: TENANT_SECRET,
    baseURL: "http://localhost:3000",
    brand: "Test Gym",
    email,
    limiter: new RateLimiter(redis, "test:rl:tenant"),
  });
  platformAuth = createPlatformAuth({
    db: platform,
    secret: PLATFORM_SECRET,
    baseURL: "http://localhost:3001",
    brand: "Test Gym",
    email,
    limiter: new RateLimiter(redis, "test:rl:platform"),
  });
  await upsertPasswordUser(app, {
    email: "staff@a.test",
    name: "Staff",
    password: PASSWORD,
  });
  await upsertPlatformUser(platform, {
    email: "ops@platform.test",
    name: "Ops",
    password: PASSWORD,
    role: "SUPER_ADMIN",
  });
});

afterAll(async () => {
  await redis?.flushdb();
  redis?.disconnect();
  await app?.$disconnect();
  await platform?.$disconnect();
  await db?.drop();
});

describe("RateLimiter", () => {
  it("allows up to the limit in a window, then blocks with a retry time", async () => {
    const limiter = new RateLimiter(redis, "test:rl:unit");
    const { limit } = RATE_LIMITS["reset:account"];
    for (let i = 0; i < limit; i++)
      expect((await limiter.hit("reset:account", "u1")).allowed).toBe(true);
    const blocked = await limiter.hit("reset:account", "u1");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    // Other subjects are unaffected.
    expect((await limiter.hit("reset:account", "u2")).allowed).toBe(true);
    await expect(limiter.consume("reset:account", "u1")).rejects.toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
    });
  });
});

describe("tenant realm sign-in", () => {
  it("locks the account after repeated wrong passwords, even for the right one", async () => {
    const { limit } = RATE_LIMITS["signin-fail:account"];
    for (let i = 0; i < limit; i++) {
      await expect(
        tenantAuth.api.signInEmail({
          body: { email: "staff@a.test", password: "wrong-password!!" },
          headers: headersFrom(`10.0.0.${i}`),
        }),
      ).rejects.toMatchObject({ status: "UNAUTHORIZED" });
    }
    await expect(
      tenantAuth.api.signInEmail({
        body: { email: "staff@a.test", password: PASSWORD },
        headers: headersFrom("10.0.1.1"),
      }),
    ).rejects.toMatchObject({ status: "TOO_MANY_REQUESTS" });
    await redis.del("test:rl:tenant:signin-fail:account:staff@a.test");
  });

  it("limits sign-in attempts per IP", async () => {
    const { limit } = RATE_LIMITS["signin:ip"];
    const ip = "10.9.9.9";
    for (let i = 0; i < limit; i++) {
      await tenantAuth.api
        .signInEmail({
          body: { email: `nobody${i}@a.test`, password: "whatever-123" },
          headers: headersFrom(ip),
        })
        .catch(() => {});
    }
    await expect(
      tenantAuth.api.signInEmail({
        body: { email: "staff@a.test", password: PASSWORD },
        headers: headersFrom(ip),
      }),
    ).rejects.toMatchObject({ status: "TOO_MANY_REQUESTS" });
  });

  it("a tenant session is never valid in the platform realm, and vice versa", async () => {
    const tenantRes = await tenantAuth.api.signInEmail({
      body: { email: "staff@a.test", password: PASSWORD },
      headers: headersFrom("10.1.0.1"),
      returnHeaders: true,
    });
    const tenantCookie = cookieFrom(tenantRes.headers);
    expect(tenantCookie).toMatch(/^gym\.session_token=/);
    expect(
      await tenantAuth.api.getSession({
        headers: headersFrom("10.1.0.1", tenantCookie),
      }),
    ).not.toBeNull();
    expect(
      await platformAuth.api.getSession({
        headers: headersFrom("10.1.0.1", tenantCookie),
      }),
    ).toBeNull();

    const platformRes = await platformAuth.api.signInEmail({
      body: { email: "ops@platform.test", password: PASSWORD },
      headers: headersFrom("10.1.0.2"),
      returnHeaders: true,
    });
    const platformCookie = cookieFrom(platformRes.headers);
    expect(platformCookie).toMatch(/^gymadmin\.session_token=/);
    expect(
      await tenantAuth.api.getSession({
        headers: headersFrom("10.1.0.2", platformCookie),
      }),
    ).toBeNull();

    // Even with the tenant cookie renamed to the platform name, the platform realm rejects it
    // (different secret, different session table).
    const forged = tenantCookie.replace(/^gym\./, "gymadmin.");
    expect(
      await platformAuth.api.getSession({
        headers: headersFrom("10.1.0.1", forged),
      }),
    ).toBeNull();
  });

  it("a signed-in tenant user with no gym is sent to onboarding/picker, not into a tenant", async () => {
    const res = await tenantAuth.api.signInEmail({
      body: { email: "staff@a.test", password: PASSWORD },
      headers: headersFrom("10.2.0.1"),
      returnHeaders: true,
    });
    const state = await resolveTenantSession({
      auth: tenantAuth,
      db: app,
      headers: headersFrom("10.2.0.1", cookieFrom(res.headers)),
    });
    expect(state.kind).toBe("no-tenant");
  });
});

/** Waits for the newest email to `to` matching `subject` (Better Auth may send in the background). */
async function mailTo(to: string, subject: RegExp, after = 0) {
  for (let i = 0; i < 50; i++) {
    const found = email.sent
      .slice(after)
      .filter((m) => m.to === to && subject.test(m.subject))
      .at(-1);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`no "${subject}" email to ${to}`);
}
const codeIn = (text: string) => /\b(\d{6})\b/.exec(text)![1]!;

describe("sign-up email code (no verification link)", () => {
  it("emails a 6-digit code; a wrong code fails, the right one verifies, signs in and counts as the OTP", async () => {
    const who = "new-owner@a.test";
    const h = headersFrom("10.4.0.1");
    const before = email.sent.length;
    await tenantAuth.api.signUpEmail({
      body: { name: "New Owner", email: who, password: PASSWORD },
      headers: h,
    });
    const mail = await mailTo(who, /verification code/, before);
    expect(mail.text).not.toMatch(/https?:\/\//); // a code, not a link
    const code = codeIn(mail.text);

    // The code is stored hashed, never as typed.
    const stored = await app.verification.findMany({
      where: { identifier: { contains: who } },
    });
    expect(stored.length).toBe(1);
    expect(stored[0]!.value).not.toContain(code);

    const wrong = code === "000000" ? "111111" : "000000";
    await expect(
      verifyEmailWithCode(tenantAuth, app, {
        email: who,
        code: wrong,
        headers: h,
      }),
    ).rejects.toMatchObject({ body: { code: "INVALID_OTP" } });

    const { userId } = await verifyEmailWithCode(tenantAuth, app, {
      email: who,
      code,
      headers: h,
    });
    const user = await app.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.emailVerified).toBe(true);
    const sessions = await app.session.findMany({ where: { userId } });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.mfaVerifiedAt).not.toBeNull();

    // Single use.
    await expect(
      verifyEmailWithCode(tenantAuth, app, { email: who, code, headers: h }),
    ).rejects.toBeTruthy();
  });

  it("signing in before verifying is refused and emails a fresh code", async () => {
    const who = "late-owner@a.test";
    const h = headersFrom("10.4.0.2");
    await tenantAuth.api.signUpEmail({
      body: { name: "Late Owner", email: who, password: PASSWORD },
      headers: h,
    });
    await mailTo(who, /verification code/);
    const before = email.sent.length;
    await expect(
      tenantAuth.api.signInEmail({
        body: { email: who, password: PASSWORD },
        headers: h,
      }),
    ).rejects.toMatchObject({ body: { code: "EMAIL_NOT_VERIFIED" } });
    const fresh = await mailTo(who, /verification code/, before);
    await verifyEmailWithCode(tenantAuth, app, {
      email: who,
      code: codeIn(fresh.text),
      headers: h,
    });
  });

  it("never sends or accepts a code for an already-verified account (no password-free sign-in)", async () => {
    const h = headersFrom("10.4.0.3");
    const before = email.sent.length;
    await sendEmailCode(tenantAuth, { email: "staff@a.test", headers: h });
    await new Promise((r) => setTimeout(r, 200));
    expect(
      email.sent.slice(before).filter((m) => m.to === "staff@a.test"),
    ).toHaveLength(0);
    // Even with a code planted for it, verification refuses to sign the account in.
    const otp = await tenantAuth.api.createVerificationOTP({
      body: { email: "staff@a.test", type: "email-verification" },
    });
    const sessionsBefore = await app.session.count({
      where: { user: { email: "staff@a.test" } },
    });
    await expect(
      verifyEmailWithCode(tenantAuth, app, {
        email: "staff@a.test",
        code: otp,
        headers: h,
      }),
    ).rejects.toMatchObject({ body: { code: "EMAIL_ALREADY_VERIFIED" } });
    expect(
      await app.session.count({ where: { user: { email: "staff@a.test" } } }),
    ).toBe(sessionsBefore);
  });

  it("signing up again with an existing email: verified → 'you already have an account' email, unverified → a fresh code", async () => {
    const h = headersFrom("10.4.0.6");
    // Verified account: no code (it would never work), an email saying to sign in instead.
    let before = email.sent.length;
    const res = await tenantAuth.api.signUpEmail({
      body: {
        name: "Again",
        email: "staff@a.test",
        password: "another-password-1",
      },
      headers: h,
    });
    expect(res.user.email).toBe("staff@a.test"); // looks like a normal sign-up
    const exists = await mailTo("staff@a.test", /already have/, before);
    expect(exists.text).toContain("http://localhost:3000/sign-in");
    expect(
      email.sent
        .slice(before)
        .filter((m) => /verification code/.test(m.subject)),
    ).toHaveLength(0);
    // The password didn't change.
    await expect(
      tenantAuth.api.signInEmail({
        body: { email: "staff@a.test", password: "another-password-1" },
        headers: headersFrom("10.4.0.7"),
      }),
    ).rejects.toBeTruthy();

    // Unverified account signing up again: a fresh code that works.
    const who = "twice@a.test";
    await tenantAuth.api.signUpEmail({
      body: { name: "Twice", email: who, password: PASSWORD },
      headers: h,
    });
    await mailTo(who, /verification code/);
    before = email.sent.length;
    await tenantAuth.api.signUpEmail({
      body: { name: "Twice", email: who, password: PASSWORD },
      headers: h,
    });
    const fresh = await mailTo(who, /verification code/, before);
    await verifyEmailWithCode(tenantAuth, app, {
      email: who,
      code: codeIn(fresh.text),
      headers: h,
    });
  });

  it("the plugin's code sign-in, reset and check endpoints are switched off", async () => {
    for (const path of [
      "/sign-in/email-otp",
      "/forget-password/email-otp",
      "/email-otp/reset-password",
      "/email-otp/check-verification-otp",
    ]) {
      const res = await tenantAuth.handler(
        new Request(`http://localhost:3000/api/auth${path}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "http://localhost:3000",
          },
          body: JSON.stringify({ email: "staff@a.test", otp: "123456" }),
        }),
      );
      expect(res.status, path).toBe(404);
    }
  });

  it("rate-limits wrong codes per account", async () => {
    const who = "guesser@a.test";
    await tenantAuth.api.signUpEmail({
      body: { name: "Guesser", email: who, password: PASSWORD },
      headers: headersFrom("10.4.0.5"),
    });
    await mailTo(who, /verification code/);
    const { limit } = RATE_LIMITS["otp-verify:account"];
    for (let i = 0; i < limit; i++) {
      await verifyEmailWithCode(tenantAuth, app, {
        email: who,
        code: "000000",
        // A new IP each time: the per-account limit still applies.
        headers: headersFrom(`10.5.0.${i + 1}`),
      }).catch(() => {});
    }
    await expect(
      verifyEmailWithCode(tenantAuth, app, {
        email: who,
        code: "000000",
        headers: headersFrom("10.5.1.1"),
      }),
    ).rejects.toMatchObject({ status: "TOO_MANY_REQUESTS" });
  });
});

describe("platform realm", () => {
  it("has no self-signup", async () => {
    await expect(
      platformAuth.api.signUpEmail({
        body: {
          email: "intruder@platform.test",
          password: "intruder-password-1",
          name: "X",
        },
        headers: headersFrom("10.3.0.1"),
      }),
    ).rejects.toBeTruthy();
    expect(
      await platform.platformUser.count({
        where: { email: "intruder@platform.test" },
      }),
    ).toBe(0);
  });

  it("requires the email OTP after the password", async () => {
    const res = await platformAuth.api.signInEmail({
      body: { email: "ops@platform.test", password: PASSWORD },
      headers: headersFrom("10.3.0.2"),
      returnHeaders: true,
    });
    const state = await resolvePlatformSession({
      auth: platformAuth,
      db: platform,
      headers: headersFrom("10.3.0.2", cookieFrom(res.headers)),
    });
    expect(state.kind).toBe("mfa-required");
  });
});
