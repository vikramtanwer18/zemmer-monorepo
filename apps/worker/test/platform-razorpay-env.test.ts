import { platformRazorpayFromEnv, workerEnvSchema } from "@gym/env";
import { describe, expect, it } from "vitest";

// SaaS billing keys in .env (D-06 amendment, 2026-11-28).
const base = {
  NODE_ENV: "development",
  APP_URL: "http://localhost:3000",
  ADMIN_URL: "http://localhost:3001",
  DATABASE_URL: "postgresql://a:b@localhost:5432/gym",
  PLATFORM_DATABASE_URL: "postgresql://a:b@localhost:5432/gym",
  REDIS_URL: "redis://localhost:6379",
  S3_ENDPOINT: "http://localhost:9000",
  S3_REGION: "ap-south-1",
  S3_BUCKET: "gym",
  S3_ACCESS_KEY_ID: "minio",
  S3_SECRET_ACCESS_KEY: "minio-secret",
  EMAIL_PROVIDER: "memory",
  EMAIL_FROM: "Zemmer <noreply@zemmer.in>",
  DATA_ENCRYPTION_KEY: "dev-only-data-encryption-key-0123456789abcdef",
};
const issues = (env: Record<string, string>) => {
  const r = workerEnvSchema.safeParse(env);
  return r.success ? [] : r.error.issues.map((i) => String(i.path[0]));
};

describe("platform Razorpay keys from the environment", () => {
  it("key id and secret go together; the key id must be a Razorpay one", () => {
    expect(
      issues({ ...base, PLATFORM_RAZORPAY_KEY_ID: "rzp_test_Abc123" }),
    ).toContain("PLATFORM_RAZORPAY_KEY_SECRET");
    expect(
      issues({
        ...base,
        PLATFORM_RAZORPAY_KEY_ID: "sk_live_x",
        PLATFORM_RAZORPAY_KEY_SECRET: "s".repeat(12),
      }),
    ).toContain("PLATFORM_RAZORPAY_KEY_ID");
  });

  it("the webhook secret may wait in development, not in a real deployment", () => {
    const keys = {
      PLATFORM_RAZORPAY_KEY_ID: "rzp_test_Abc123",
      PLATFORM_RAZORPAY_KEY_SECRET: "s".repeat(12),
    };
    expect(issues({ ...base, ...keys })).toEqual([]);
    expect(
      issues({
        ...base,
        ...keys,
        NODE_ENV: "production",
        APP_URL: "https://app.zemmer.in",
        ADMIN_URL: "https://admin.zemmer.in",
      }),
    ).toContain("PLATFORM_RAZORPAY_WEBHOOK_SECRET");
  });

  it("the mode comes from the key id; nothing set means the console account is used", () => {
    expect(
      platformRazorpayFromEnv({
        PLATFORM_RAZORPAY_KEY_ID: "rzp_live_Abc123",
        PLATFORM_RAZORPAY_KEY_SECRET: "secret",
      }),
    ).toMatchObject({ mode: "LIVE", webhookSecret: null });
    expect(
      platformRazorpayFromEnv({
        PLATFORM_RAZORPAY_KEY_ID: "rzp_test_Abc123",
        PLATFORM_RAZORPAY_KEY_SECRET: "secret",
        PLATFORM_RAZORPAY_WEBHOOK_SECRET: "whsec_123456",
      }),
    ).toMatchObject({ mode: "TEST", webhookSecret: "whsec_123456" });
    expect(platformRazorpayFromEnv({})).toBeNull();
  });
});
