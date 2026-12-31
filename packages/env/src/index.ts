import { z } from "zod";

const postgresUrl = z
  .string()
  .regex(/^postgres(ql)?:\/\//, "must be a postgresql:// connection string");
const redisUrl = z
  .string()
  .regex(/^rediss?:\/\//, "must be a redis:// or rediss:// URL");

/** Settings every process needs. */
export const sharedSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
});

export const urlsSchema = z.object({
  APP_URL: z.url(),
  ADMIN_URL: z.url(),
});

/** Runtime connection for web + worker (role gym_app, RLS applies). */
export const appDatabaseSchema = z.object({
  DATABASE_URL: postgresUrl,
});

/** Runtime connection for admin (role gym_platform). */
export const platformDatabaseSchema = z.object({
  PLATFORM_DATABASE_URL: postgresUrl,
});

export const redisSchema = z.object({
  REDIS_URL: redisUrl,
});

export const storageSchema = z.object({
  /** Leave unset on AWS; set to the MinIO URL locally. */
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: z.stringbool().default(false),
});

/**
 * resend = Resend (default; dev and production); file = automated tests (messages written to
 * <repo>/.dev-mail, nothing sent); memory = unit tests; smtp / ses = optional alternatives.
 */
export const emailSchema = z.object({
  EMAIL_PROVIDER: z
    .enum(["resend", "file", "smtp", "ses", "memory"])
    .default("resend"),
  /** file provider only: where messages are written (default <repo>/.dev-mail). */
  EMAIL_FILE_DIR: z.string().min(1).optional(),
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SES_REGION: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(3),
  /** Resend: API key (secret) and the sender on a domain verified in Resend (falls back to EMAIL_FROM). */
  RESEND_API_KEY: z.string().min(1).optional(),
  RESEND_FROM_EMAIL: z.string().min(3).optional(),
  /** Reply-To for transactional mail (the sender is a no-reply address). */
  PLATFORM_SUPPORT_EMAIL: z.email().optional(),
});

function checkEmailProvider(
  env: {
    EMAIL_PROVIDER: string;
    SMTP_HOST?: string;
    SMTP_PORT?: number;
    SES_REGION?: string;
    RESEND_API_KEY?: string;
    RESEND_FROM_EMAIL?: string;
    EMAIL_FROM?: string;
  },
  ctx: z.RefinementCtx,
) {
  if (env.EMAIL_PROVIDER === "resend") {
    if (!env.RESEND_API_KEY?.startsWith("re_"))
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_API_KEY"],
        message: "required when EMAIL_PROVIDER=resend (starts with re_)",
      });
    const from = env.RESEND_FROM_EMAIL || env.EMAIL_FROM || "";
    if (/@[^>\s]*\.(local|test|invalid|example)>?$/i.test(from.trim()))
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_FROM_EMAIL"],
        message:
          "Resend needs a sender on a domain verified in Resend (set RESEND_FROM_EMAIL)",
      });
  }
  if (env.EMAIL_PROVIDER === "smtp" && (!env.SMTP_HOST || !env.SMTP_PORT)) {
    ctx.addIssue({
      code: "custom",
      path: ["SMTP_HOST"],
      message: "required when EMAIL_PROVIDER=smtp",
    });
  }
  if (env.EMAIL_PROVIDER === "ses" && !env.SES_REGION) {
    ctx.addIssue({
      code: "custom",
      path: ["SES_REGION"],
      message: "required when EMAIL_PROVIDER=ses",
    });
  }
}

const secret = (name: string) =>
  z
    .string()
    .min(
      32,
      `${name} must be at least 32 characters (openssl rand -base64 32)`,
    );

/** Shown in emails and page titles. */
export const brandSchema = z.object({
  APP_NAME: z.string().min(1).default("Zemmer"),
});

/** Tenant realm (apps/web). Google sign-in is offered only when both Google values are set. */
export const tenantAuthSchema = z.object({
  AUTH_SECRET: secret("AUTH_SECRET"),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
});

/**
 * Key-encryption key for secrets stored in the database (member pass secrets now, payment and
 * WhatsApp credentials later). In production it comes from Secrets Manager / SSM. The optional
 * previous key lets old records be read during a key rotation.
 */
export const encryptionSchema = z.object({
  DATA_ENCRYPTION_KEY: secret("DATA_ENCRYPTION_KEY"),
  DATA_ENCRYPTION_KEY_PREVIOUS: secret(
    "DATA_ENCRYPTION_KEY_PREVIOUS",
  ).optional(),
});

/**
 * M4 payments. PAYMENTS_FAKE_ENABLED lets gyms (and the platform) connect the fake provider:
 * development, tests and demos only; refused in a real deployment.
 */
export const paymentsSchema = z.object({
  PAYMENTS_FAKE_ENABLED: z.stringbool().default(false),
});

/**
 * M6 WhatsApp (D-12). One Meta app for the platform: its secret signs every webhook, the verify
 * token answers Meta's subscription handshake. Empty until the operator has a Meta app; the
 * webhook then refuses everything. WHATSAPP_FAKE_ENABLED: development/tests only.
 */
export const whatsappSchema = z.object({
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
  /** Embedded Signup configuration id (only once the Tech Provider approval exists). */
  META_EMBEDDED_SIGNUP_CONFIG_ID: z.string().optional(),
  WHATSAPP_FAKE_ENABLED: z.stringbool().default(false),
});

/**
 * M8 AI Copilot. The provider (base URL, model, key) is configured by platform admins in the
 * console and stored encrypted. AI_FAKE_ENABLED answers with a deterministic fake instead
 * (development, tests and demos only; refused in a real deployment).
 */
export const aiSchema = z.object({
  AI_FAKE_ENABLED: z.stringbool().default(false),
});

/**
 * Marketing website(s) allowed to read the public price list (GET /api/public/v1/plans) from a
 * browser: comma-separated origins, e.g. "http://localhost:3000,https://zemmer.in". Empty = no CORS
 * (server-side fetches still work).
 */
export const publicSiteSchema = z.object({
  PUBLIC_SITE_ORIGINS: z
    .string()
    .default("")
    .transform((v) =>
      v
        .split(",")
        .map((o) => o.trim().replace(/\/$/, ""))
        .filter(Boolean),
    )
    .pipe(
      z.array(
        z
          .url()
          .refine(
            (u) => /^https?:\/\/[^/]+$/.test(u),
            "an origin: scheme + host (+ port), no path",
          ),
      ),
    ),
});

/**
 * SaaS billing: the operator's own Razorpay account (gyms pay Zemmer). Key id + key secret together,
 * or neither (then the account entered in Admin → Billing setup is used). The webhook secret is
 * required in a real deployment; in development it may stay empty until a public webhook URL exists
 * (webhooks are then refused and the state comes from asking Razorpay). Mode comes from the key id:
 * rzp_test_… = test, rzp_live_… = live. Server secrets: never commit them (D-06 amendment).
 */
export const platformRazorpaySchema = z.object({
  PLATFORM_RAZORPAY_KEY_ID: z
    .string()
    .trim()
    .regex(
      /^rzp_(test|live)_[A-Za-z0-9]+$/,
      "must start with rzp_test_ or rzp_live_",
    )
    .optional(),
  PLATFORM_RAZORPAY_KEY_SECRET: z.string().trim().min(8).optional(),
  PLATFORM_RAZORPAY_WEBHOOK_SECRET: z.string().trim().min(8).optional(),
});

function checkPlatformRazorpay(
  env: Record<string, unknown>,
  ctx: z.RefinementCtx,
) {
  const has = (k: string) => typeof env[k] === "string" && env[k] !== "";
  const id = has("PLATFORM_RAZORPAY_KEY_ID");
  const secret = has("PLATFORM_RAZORPAY_KEY_SECRET");
  if (id !== secret)
    ctx.addIssue({
      code: "custom",
      path: [id ? "PLATFORM_RAZORPAY_KEY_SECRET" : "PLATFORM_RAZORPAY_KEY_ID"],
      message:
        "set PLATFORM_RAZORPAY_KEY_ID and PLATFORM_RAZORPAY_KEY_SECRET together",
    });
  const deployed = env.NODE_ENV === "production" && !isLocalUrl(env.APP_URL);
  if (id && deployed && !has("PLATFORM_RAZORPAY_WEBHOOK_SECRET"))
    ctx.addIssue({
      code: "custom",
      path: ["PLATFORM_RAZORPAY_WEBHOOK_SECRET"],
      message:
        "required in production: payments and renewals are recorded from Razorpay's webhooks",
    });
}

/** The platform Razorpay account from the environment, or null when not configured there. */
export function platformRazorpayFromEnv(env: {
  PLATFORM_RAZORPAY_KEY_ID?: string;
  PLATFORM_RAZORPAY_KEY_SECRET?: string;
  PLATFORM_RAZORPAY_WEBHOOK_SECRET?: string;
}): {
  keyId: string;
  keySecret: string;
  /** Null until set (development only): webhooks are then refused. */
  webhookSecret: string | null;
  mode: "TEST" | "LIVE";
} | null {
  const keyId = env.PLATFORM_RAZORPAY_KEY_ID;
  const keySecret = env.PLATFORM_RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return {
    keyId,
    keySecret,
    webhookSecret: env.PLATFORM_RAZORPAY_WEBHOOK_SECRET || null,
    mode: keyId.startsWith("rzp_live_") ? "LIVE" : "TEST",
  };
}

/** Signs gym-app → admin-app requests (SaaS checkout); the same value in both apps. */
export const internalSchema = z.object({
  PLATFORM_INTERNAL_SECRET: secret("PLATFORM_INTERNAL_SECRET"),
});

/**
 * The marketing website (zemmer.in) sends its leads and page views to apps/admin with this key
 * (`Authorization: Bearer …`). Unset: the website endpoints answer 503 and nothing is stored.
 */
export const websiteIngestSchema = z.object({
  WEBSITE_INGEST_KEY: z
    .string()
    .min(
      32,
      "WEBSITE_INGEST_KEY must be at least 32 characters (openssl rand -hex 32)",
    )
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /**
   * Place names for locations visitors share: "nominatim" sends the (rounded) coordinates to
   * OpenStreetMap Nominatim; "off" stores coordinates only.
   */
  WEBSITE_GEOCODER: z.enum(["nominatim", "off"]).default("nominatim"),
});

/** Platform realm (apps/admin): a different secret from the tenant realm (D-03). */
export const platformAuthSchema = z.object({
  ADMIN_AUTH_SECRET: secret("ADMIN_AUTH_SECRET"),
});

/** A production build served from this machine (local `next start`, e2e tests). */
function isLocalUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(
      new URL(value).hostname,
    );
  } catch {
    return false;
  }
}

/**
 * Refuses development placeholder secrets in a real deployment: production mode on a
 * non-localhost URL. Local production builds (e2e) may keep the placeholders.
 */
function checkSecrets(env: Record<string, unknown>, ctx: z.RefinementCtx) {
  if (env.NODE_ENV !== "production" || isLocalUrl(env.APP_URL)) return;
  if (env.WHATSAPP_FAKE_ENABLED === true)
    ctx.addIssue({
      code: "custom",
      path: ["WHATSAPP_FAKE_ENABLED"],
      message: "the fake WhatsApp provider must not be enabled in production",
    });
  if (env.EMAIL_PROVIDER === "file" || env.EMAIL_PROVIDER === "memory")
    ctx.addIssue({
      code: "custom",
      path: ["EMAIL_PROVIDER"],
      message:
        "the file/memory email providers are for tests and must not be used in production",
    });
  if (env.AI_FAKE_ENABLED === true)
    ctx.addIssue({
      code: "custom",
      path: ["AI_FAKE_ENABLED"],
      message: "the fake AI provider must not be enabled in production",
    });
  if (env.PAYMENTS_FAKE_ENABLED === true)
    ctx.addIssue({
      code: "custom",
      path: ["PAYMENTS_FAKE_ENABLED"],
      message: "the fake payment provider must not be enabled in production",
    });
  for (const key of [
    "AUTH_SECRET",
    "ADMIN_AUTH_SECRET",
    "DATA_ENCRYPTION_KEY",
    "PLATFORM_INTERNAL_SECRET",
    "WEBSITE_INGEST_KEY",
  ]) {
    const value = env[key];
    if (typeof value === "string" && value.includes("dev-only")) {
      ctx.addIssue({
        code: "custom",
        path: [key],
        message: "replace the development placeholder",
      });
    }
  }
  if (env.DATA_ENCRYPTION_KEY && env.DATA_ENCRYPTION_KEY === env.AUTH_SECRET) {
    ctx.addIssue({
      code: "custom",
      path: ["DATA_ENCRYPTION_KEY"],
      message: "must differ from AUTH_SECRET",
    });
  }
  if (env.AUTH_SECRET && env.AUTH_SECRET === env.ADMIN_AUTH_SECRET) {
    ctx.addIssue({
      code: "custom",
      path: ["ADMIN_AUTH_SECRET"],
      message: "must differ from AUTH_SECRET",
    });
  }
}

const refine = (env: Record<string, unknown>, ctx: z.RefinementCtx) => {
  checkEmailProvider(env as Parameters<typeof checkEmailProvider>[0], ctx);
  checkSecrets(env, ctx);
  checkPlatformRazorpay(env, ctx);
};

export const webEnvSchema = sharedSchema
  .extend(urlsSchema.shape)
  .extend(brandSchema.shape)
  .extend(appDatabaseSchema.shape)
  .extend(redisSchema.shape)
  .extend(storageSchema.shape)
  .extend(emailSchema.shape)
  .extend(tenantAuthSchema.shape)
  .extend(encryptionSchema.shape)
  .extend(paymentsSchema.shape)
  .extend(internalSchema.shape)
  .extend(whatsappSchema.shape)
  .extend(aiSchema.shape)
  .extend(publicSiteSchema.shape)
  .superRefine(refine);

export const adminEnvSchema = sharedSchema
  .extend(urlsSchema.shape)
  .extend(brandSchema.shape)
  .extend(platformDatabaseSchema.shape)
  .extend(redisSchema.shape)
  .extend(emailSchema.shape)
  .extend(platformAuthSchema.shape)
  .extend(encryptionSchema.shape)
  .extend(paymentsSchema.shape)
  .extend(platformRazorpaySchema.shape)
  .extend(internalSchema.shape)
  .extend(whatsappSchema.shape)
  .extend(aiSchema.shape)
  .extend(websiteIngestSchema.shape)
  .superRefine(refine);

export const workerEnvSchema = sharedSchema
  .extend(urlsSchema.shape)
  .extend(brandSchema.shape)
  .extend(appDatabaseSchema.shape)
  .extend(platformDatabaseSchema.shape)
  .extend(redisSchema.shape)
  .extend(storageSchema.shape)
  .extend(emailSchema.shape)
  .extend(encryptionSchema.shape)
  .extend(paymentsSchema.shape)
  .extend(platformRazorpaySchema.shape)
  .extend(whatsappSchema.shape)
  .extend({
    WORKER_HEALTH_PORT: z.coerce.number().int().positive().default(4100),
  })
  .superRefine(refine);

export type WebEnv = z.infer<typeof webEnvSchema>;
export type AdminEnv = z.infer<typeof adminEnvSchema>;
export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export class EnvValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(
      `Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}`,
    );
    this.name = "EnvValidationError";
  }
}

/**
 * Validates `source` (default `process.env`) against `schema`.
 * Empty strings count as "not set". Throws one error listing every problem.
 */
export function loadEnv<S extends z.ZodType>(
  schema: S,
  source: Record<string, string | undefined> = process.env,
): z.infer<S> {
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(
      ([, value]) => value !== undefined && value !== "",
    ),
  );
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map(
        (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
      ),
    );
  }
  return result.data;
}

/**
 * A cache key for "the environment changed" (`next dev` reloads `.env` into process.env when the
 * file is saved). Kept in memory only, never logged. Next's own per-process keys are ignored.
 */
export function envFingerprint(
  source: Record<string, string | undefined> = process.env,
): string {
  return Object.keys(source)
    .filter((k) => !/^(__NEXT|NEXT_|npm_|TURBO_)/.test(k))
    .sort()
    .map((k) => `${k}=${source[k] ?? ""}`)
    .join("\n");
}

/**
 * `load()` once in production; in development again whenever the environment changes, so a saved
 * `.env` takes effect without restarting the dev server.
 */
export function cachedEnv<T>(load: () => T): () => T {
  let cached: { key: string; value: T } | undefined;
  return () => {
    const key =
      process.env.NODE_ENV === "production" ? "production" : envFingerprint();
    if (!cached || cached.key !== key) cached = { key, value: load() };
    return cached.value;
  };
}
