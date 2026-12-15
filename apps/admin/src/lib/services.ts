import "server-only";
import type { OtpService } from "@gym/auth/otp";
import {
  createPlatformAuth,
  createPlatformOtp,
  type PlatformAuth,
} from "@gym/auth/platform";
import { RateLimiter } from "@gym/auth/rate-limit";
import { createSecretBox } from "@gym/core/crypto";
import { redisEntitlementCache } from "@gym/core/entitlements";
import type { BillingDeps } from "@gym/core/saas-billing";
import { subscriptionProviderFactory } from "@gym/integrations/payments";
import { createRedisConnection } from "@gym/core/jobs";
import type { OwnerInviteMailer, PlatformDeps } from "@gym/core/platform";
import type { PrismaClient } from "@gym/db";
import {
  createEmailSender,
  describeSendError,
  emailConfigFromEnv,
  ownerInviteEmail,
  reportSendFailures,
} from "@gym/integrations/email";
import { createLogger } from "@gym/core/logger";
import { platformRazorpayFromEnv, type AdminEnv } from "@gym/env";
import type { Redis } from "ioredis";
import { getEnv } from "@/env";
import { getDb } from "@/lib/db";

export type AdminServices = {
  db: PrismaClient;
  redis: Redis;
  deps: PlatformDeps;
  /** SaaS billing: the platform payment account lives only here and in the worker. */
  billing: BillingDeps;
  fakePayments: boolean;
  /** Shared with apps/web for signed owner billing requests. */
  internalSecret: string;
  appUrl: string;
  auth: PlatformAuth;
  otp: OtpService;
  brand: string;
  ownerInviteMailer: OwnerInviteMailer;
};

const globalForServices = globalThis as typeof globalThis & {
  __gymAdminServices?: { env: AdminEnv; services: AdminServices };
  __gymAdminRedis?: Redis;
};

let log: ReturnType<typeof createLogger> | undefined;

/**
 * Built on first use (never at import), so `next build` needs no secrets. Rebuilt when the
 * environment changes (development: a saved `.env`, e.g. a new email provider, takes effect at once).
 */
export function services(): AdminServices {
  const env = getEnv();
  const cached = globalForServices.__gymAdminServices;
  if (cached?.env === env) return cached.services;
  const db = getDb();
  globalForServices.__gymAdminRedis ??= createRedisConnection(env.REDIS_URL);
  const redis = globalForServices.__gymAdminRedis;
  const email = reportSendFailures(
    createEmailSender(emailConfigFromEnv(env)),
    (err, message) => {
      log ??= createLogger({ name: "email", level: env.LOG_LEVEL });
      // The domain only: the address is personal data, and the subject can carry a sign-in code.
      log.error(
        {
          provider: env.EMAIL_PROVIDER,
          toDomain: message.to.split("@")[1],
          reason: describeSendError(err),
        },
        "email not sent",
      );
    },
  );
  // A separate key prefix from the tenant realm: limits never interfere across realms.
  const limiter = new RateLimiter(redis, "gym:rl:platform");
  const brand = env.APP_NAME;
  const appUrl = env.APP_URL.replace(/\/$/, "");

  const entitlements = redisEntitlementCache(redis);
  const adminUrl = env.ADMIN_URL.replace(/\/$/, "");
  const built: AdminServices = {
    db,
    redis,
    deps: { db, entitlements },
    billing: {
      db,
      entitlements,
      secrets: createSecretBox({
        key: env.DATA_ENCRYPTION_KEY,
        previousKey: env.DATA_ENCRYPTION_KEY_PREVIOUS,
      }),
      appUrl,
      allowFake: env.PAYMENTS_FAKE_ENABLED,
      // PLATFORM_RAZORPAY_* in the environment wins over the console-saved account.
      envAccount: platformRazorpayFromEnv(env),
      subscriptions: subscriptionProviderFactory({
        fakeEnabled: env.PAYMENTS_FAKE_ENABLED,
        redis,
        fakeCheckoutBase: `${adminUrl}/dev/fake-subscribe`,
      }),
    },
    fakePayments: env.PAYMENTS_FAKE_ENABLED,
    internalSecret: env.PLATFORM_INTERNAL_SECRET,
    appUrl,
    auth: createPlatformAuth({
      db,
      secret: env.ADMIN_AUTH_SECRET,
      baseURL: env.ADMIN_URL.replace(/\/$/, ""),
      brand,
      email,
      limiter,
    }),
    otp: createPlatformOtp({
      db,
      secret: env.ADMIN_AUTH_SECRET,
      brand,
      email,
      limiter,
    }),
    brand,
    // Owner invitations link to the tenant app, where the owner signs up / in.
    ownerInviteMailer: async (message) => {
      await email.send({
        to: message.to,
        ...ownerInviteEmail({
          brand,
          tenantName: message.tenantName,
          url: `${appUrl}/invite/${message.token}`,
          expiresAt: message.expiresAt,
        }),
      });
    },
  };
  globalForServices.__gymAdminServices = { env, services: built };
  return built;
}
