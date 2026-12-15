import { randomUUID } from "node:crypto";
import type { TenantTransaction } from "@gym/db";
import type { AiClient } from "@gym/integrations/ai";
import { testAiConnection } from "@gym/integrations/ai";
import { z } from "zod";
import type { SecretBox } from "../crypto/secret-box";
import { AppError } from "../errors";
import {
  recordPlatformAudit,
  requirePlatformPermission,
  type PlatformContext,
  type PlatformDeps,
} from "../platform";
import { parseInput } from "../validation";

/**
 * The platform AI provider (one row, platform.ai_provider). Platform admins switch provider/model
 * here without code changes. The key is sealed with the SecretBox, shown only as its last 4
 * characters, and never returned to a browser. Gyms' runtime reads only the columns it needs.
 */

export type AiClientFactory = (config: {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
}) => AiClient;

export type AiRuntimeConfig = {
  label: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
  maxTokens: number;
  enabled: boolean;
  supportsTools: boolean | null;
  logRetentionDays: number;
  tenantRatePerMinute: number;
};

/** Gym side (tenant transaction, column-level grant). Null when not configured. */
export async function loadAiRuntimeTx(
  tx: TenantTransaction,
  secrets: SecretBox | undefined,
): Promise<AiRuntimeConfig | null> {
  // The active provider (at most one).
  const row = await tx.aiProvider.findFirst({
    where: { active: true },
    select: {
      label: true,
      baseUrl: true,
      model: true,
      apiKeySealed: true,
      timeoutMs: true,
      maxTokens: true,
      enabled: true,
      supportsTools: true,
      logRetentionDays: true,
      tenantRatePerMinute: true,
    },
  });
  if (!row) return null;
  let apiKey = "";
  if (row.apiKeySealed) {
    if (!secrets)
      throw new Error("CoreDeps.secrets is needed to open the AI provider key");
    apiKey = secrets.decrypt(row.apiKeySealed).toString("utf8");
  }
  const { apiKeySealed: _sealed, ...rest } = row;
  void _sealed;
  return { ...rest, apiKey };
}

// --- platform admin ------------------------------------------------------------------------------

type AdminDeps = PlatformDeps & { secrets: SecretBox };

const LOCAL_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "host.docker.internal",
]);

const providerSchema = z
  .object({
    label: z.string().trim().min(2, "Name the provider.").max(60),
    baseUrl: z
      .url("Enter the API base URL, e.g. https://api.openai.com/v1.")
      .max(300)
      .refine((v) => {
        const u = new URL(v);
        return (
          u.protocol === "https:" ||
          (u.protocol === "http:" && LOCAL_HOSTS.has(u.hostname))
        );
      }, "Use https (http only for a model running on this machine)."),
    model: z
      .string()
      .trim()
      .min(1, "Enter the model id.")
      .max(120)
      .regex(/^[\w./:@-]+$/, "Model ids have no spaces."),
    /** Blank = keep the stored key. "none" = no key (some local servers). */
    apiKey: z.string().trim().max(500).optional(),
    timeoutMs: z.coerce.number().int().min(1000).max(120_000),
    maxTokens: z.coerce.number().int().min(100).max(8000),
    enabled: z.preprocess(
      (v) => v === "on" || v === "true" || v === true,
      z.boolean(),
    ),
    logRetentionDays: z.coerce.number().int().min(1).max(365),
    tenantRatePerMinute: z.coerce.number().int().min(1).max(120),
  })
  .strip();

const hint = (key: string) => (key.length >= 8 ? `…${key.slice(-4)}` : "set");

const OPENROUTER_URL = "https://openrouter.ai/api/v1";

/**
 * Catches the common mix-up of a key from one provider with another provider's URL (the provider
 * then answers 401 and the cause isn't obvious). Only for keys whose prefix says where they're from.
 */
export function keyUrlMismatch(baseUrl: string, apiKey: string): string | null {
  let host: string;
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    return null;
  }
  const openRouterUrl =
    host === "openrouter.ai" || host.endsWith(".openrouter.ai");
  if (apiKey.startsWith("sk-or-") && !openRouterUrl)
    return `This is an OpenRouter key: use the base URL ${OPENROUTER_URL}.`;
  if (openRouterUrl && apiKey.startsWith("sk-") && !apiKey.startsWith("sk-or-"))
    return "This base URL is OpenRouter, but the key isn't an OpenRouter key (they start with sk-or-).";
  return null;
}

type ProviderRow = NonNullable<
  Awaited<ReturnType<PlatformDeps["db"]["aiProvider"]["findFirst"]>>
>;

function adminView(row: ProviderRow) {
  return {
    id: row.id,
    active: row.active,
    label: row.label,
    baseUrl: row.baseUrl,
    model: row.model,
    apiKeyHint: row.apiKeyHint,
    hasKey: !!row.apiKeySealed,
    timeoutMs: row.timeoutMs,
    maxTokens: row.maxTokens,
    enabled: row.enabled,
    supportsTools: row.supportsTools,
    lastTestedAt: row.lastTestedAt,
    lastTestOk: row.lastTestOk,
    lastTestMessage: row.lastTestMessage,
    logRetentionDays: row.logRetentionDays,
    tenantRatePerMinute: row.tenantRatePerMinute,
    updatedAt: row.updatedAt,
  };
}

const activeRow = (db: PlatformDeps["db"]) =>
  db.aiProvider.findFirst({ where: { active: true } });

export async function getAiProviderForAdmin(
  deps: PlatformDeps,
  ctx: PlatformContext,
) {
  requirePlatformPermission(ctx, "platform.tenants.view");
  const rows = await deps.db.aiProvider.findMany({
    orderBy: [{ active: "desc" }, { createdAt: "asc" }],
  });
  const row = rows.find((r) => r.active) ?? null;
  const since = new Date(
    Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
  );
  const usage = await deps.db.$queryRaw<
    {
      tenant_id: string;
      requests: bigint;
      fallbacks: bigint;
      flagged: bigint;
      errors: bigint;
      prompt_tokens: bigint;
      completion_tokens: bigint;
    }[]
  >`SELECT * FROM platform_api.ai_usage(${since})`;
  const names = usage.length
    ? new Map(
        (
          await deps.db.tenant.findMany({
            where: { id: { in: usage.map((u) => u.tenant_id) } },
            select: { id: true, displayName: true },
          })
        ).map((t) => [t.id, t.displayName]),
      )
    : new Map<string, string>();
  return {
    /** The active provider (what the Copilot uses), or null. */
    provider: row ? adminView(row) : null,
    /** Every saved provider, the active one first. Keys are never included, only their hint. */
    providers: rows.map(adminView),
    usageSince: since,
    usage: usage.map((u) => ({
      tenantId: u.tenant_id,
      tenant: names.get(u.tenant_id) ?? u.tenant_id,
      requests: Number(u.requests),
      fallbacks: Number(u.fallbacks),
      flagged: Number(u.flagged),
      errors: Number(u.errors),
      promptTokens: Number(u.prompt_tokens),
      completionTokens: Number(u.completion_tokens),
    })),
  };
}

/**
 * Save the ACTIVE provider's settings (or create the first provider, active). Changing URL, model or
 * key clears the last test; enabling needs a passing test. The per-provider screens use
 * createAiProvider / updateAiProvider / activateAiProvider / updateCopilotSettings.
 */
export async function saveAiProvider(
  deps: AdminDeps,
  ctx: PlatformContext,
  raw: unknown,
) {
  requirePlatformPermission(ctx, "platform.settings.manage");
  const input = parseInput(providerSchema, raw);
  const before = await activeRow(deps.db);
  const id =
    before?.id ??
    ((await deps.db.aiProvider.findUnique({ where: { id: "default" } }))
      ? randomUUID()
      : "default");
  const newKey =
    input.apiKey && input.apiKey !== ""
      ? input.apiKey.toLowerCase() === "none"
        ? ""
        : input.apiKey
      : null;
  if (!before && newKey === null)
    throw new AppError(
      "VALIDATION_FAILED",
      'Enter the API key (or "none" for a local server without one).',
      { fields: { apiKey: ["Enter the API key."] } },
    );
  // The key that will be used: the new one, else the stored one.
  const effectiveKey =
    newKey ??
    (before?.apiKeySealed
      ? deps.secrets.decrypt(before.apiKeySealed).toString("utf8")
      : "");
  const mismatch = keyUrlMismatch(input.baseUrl, effectiveKey);
  if (mismatch)
    throw new AppError("VALIDATION_FAILED", mismatch, {
      fields: { baseUrl: [mismatch] },
    });
  const connectionChanged =
    !before ||
    before.baseUrl !== input.baseUrl ||
    before.model !== input.model ||
    newKey !== null;
  const tested = !connectionChanged && before?.lastTestOk === true;
  if (input.enabled && !tested)
    throw new AppError(
      "VALIDATION_FAILED",
      "Save the settings, run “Test connection”, then switch the Copilot on.",
      {
        fields: { enabled: ["Test the connection first."] },
      },
    );
  const data = {
    label: input.label,
    baseUrl: input.baseUrl,
    model: input.model,
    timeoutMs: input.timeoutMs,
    maxTokens: input.maxTokens,
    enabled: input.enabled,
    logRetentionDays: input.logRetentionDays,
    tenantRatePerMinute: input.tenantRatePerMinute,
    updatedById: ctx.platformUserId,
    ...(newKey !== null
      ? {
          apiKeySealed: newKey ? deps.secrets.encrypt(newKey) : null,
          apiKeyHint: newKey ? hint(newKey) : "none",
        }
      : {}),
    ...(connectionChanged
      ? {
          supportsTools: null,
          lastTestOk: null,
          lastTestedAt: null,
          lastTestMessage: null,
        }
      : {}),
  };
  await deps.db.$transaction(async (tx) => {
    await tx.aiProvider.upsert({
      where: { id },
      create: { id, ...data, active: true },
      update: data,
    });
    const view = (r: typeof data | typeof before) =>
      r && {
        label: r.label,
        baseUrl: r.baseUrl,
        model: r.model,
        timeoutMs: r.timeoutMs,
        maxTokens: r.maxTokens,
        enabled: r.enabled,
        logRetentionDays: r.logRetentionDays,
        tenantRatePerMinute: r.tenantRatePerMinute,
      };
    await recordPlatformAudit(tx, ctx, {
      action: "platform.ai_provider_updated",
      entityType: "AiProvider",
      entityId: id,
      before: view(before),
      after: view(data),
      meta: { keyChanged: newKey !== null },
    });
  });
}

// --- several providers, one active ---------------------------------------------------------------

/** Connection settings of one provider (the Copilot settings belong to the active one). */
const connectionSchema = providerSchema.pick({
  label: true,
  baseUrl: true,
  model: true,
  apiKey: true,
  timeoutMs: true,
  maxTokens: true,
});
const copilotSchema = providerSchema.pick({
  enabled: true,
  logRetentionDays: true,
  tenantRatePerMinute: true,
});

/** Blank = keep the stored key (null); "none" = no key (""); else the new key. */
function keyFromInput(apiKey: string | undefined): string | null {
  if (!apiKey) return null;
  return apiKey.toLowerCase() === "none" ? "" : apiKey;
}

function sealKey(deps: AdminDeps, key: string) {
  return {
    apiKeySealed: key ? deps.secrets.encrypt(key) : null,
    apiKeyHint: key ? hint(key) : "none",
  };
}

const CLEARED_TEST = {
  supportsTools: null,
  lastTestOk: null,
  lastTestedAt: null,
  lastTestMessage: null,
} as const;

async function findProvider(deps: AdminDeps, id: string) {
  const row = await deps.db.aiProvider.findUnique({ where: { id } });
  if (!row) throw new AppError("NOT_FOUND", "That provider doesn't exist.");
  return row;
}

/**
 * Adds a provider (not active, unless it is the first one). Test it, then make it active: the
 * Copilot keeps running on the current provider until then.
 */
export async function createAiProvider(
  deps: AdminDeps,
  ctx: PlatformContext,
  raw: unknown,
) {
  requirePlatformPermission(ctx, "platform.settings.manage");
  const input = parseInput(connectionSchema, raw);
  const key = keyFromInput(input.apiKey);
  if (key === null)
    throw new AppError(
      "VALIDATION_FAILED",
      'Enter the API key (or "none" for a local server without one).',
      { fields: { apiKey: ["Enter the API key."] } },
    );
  const mismatch = keyUrlMismatch(input.baseUrl, key);
  if (mismatch)
    throw new AppError("VALIDATION_FAILED", mismatch, {
      fields: { baseUrl: [mismatch] },
    });
  const first = !(await activeRow(deps.db));
  const id = randomUUID();
  await deps.db.$transaction(async (tx) => {
    await tx.aiProvider.create({
      data: {
        id,
        label: input.label,
        baseUrl: input.baseUrl,
        model: input.model,
        timeoutMs: input.timeoutMs,
        maxTokens: input.maxTokens,
        ...sealKey(deps, key),
        active: first,
        enabled: false,
        updatedById: ctx.platformUserId,
      },
    });
    await recordPlatformAudit(tx, ctx, {
      action: "platform.ai_provider_added",
      entityType: "AiProvider",
      entityId: id,
      after: { label: input.label, baseUrl: input.baseUrl, model: input.model },
    });
  });
  return { id, active: first };
}

/**
 * Edits one provider's connection. A changed URL, model or key clears its test; on the active
 * provider that also switches the Copilot off until it passes again (add, test and switch to a new
 * provider instead to avoid a pause).
 */
export async function updateAiProvider(
  deps: AdminDeps,
  ctx: PlatformContext,
  id: string,
  raw: unknown,
) {
  requirePlatformPermission(ctx, "platform.settings.manage");
  const input = parseInput(connectionSchema, raw);
  const before = await findProvider(deps, id);
  const newKey = keyFromInput(input.apiKey);
  const effectiveKey =
    newKey ??
    (before.apiKeySealed
      ? deps.secrets.decrypt(before.apiKeySealed).toString("utf8")
      : "");
  const mismatch = keyUrlMismatch(input.baseUrl, effectiveKey);
  if (mismatch)
    throw new AppError("VALIDATION_FAILED", mismatch, {
      fields: { baseUrl: [mismatch] },
    });
  const connectionChanged =
    before.baseUrl !== input.baseUrl ||
    before.model !== input.model ||
    newKey !== null;
  const copilotSwitchedOff =
    connectionChanged && before.active && before.enabled;
  await deps.db.$transaction(async (tx) => {
    await tx.aiProvider.update({
      where: { id },
      data: {
        label: input.label,
        baseUrl: input.baseUrl,
        model: input.model,
        timeoutMs: input.timeoutMs,
        maxTokens: input.maxTokens,
        updatedById: ctx.platformUserId,
        ...(newKey !== null ? sealKey(deps, newKey) : {}),
        ...(connectionChanged ? CLEARED_TEST : {}),
        ...(copilotSwitchedOff ? { enabled: false } : {}),
      },
    });
    await recordPlatformAudit(tx, ctx, {
      action: "platform.ai_provider_updated",
      entityType: "AiProvider",
      entityId: id,
      before: {
        label: before.label,
        baseUrl: before.baseUrl,
        model: before.model,
      },
      after: { label: input.label, baseUrl: input.baseUrl, model: input.model },
      meta: { keyChanged: newKey !== null, copilotSwitchedOff },
    });
  });
  return { connectionChanged, copilotSwitchedOff };
}

/** Removes a provider. The active one can't be removed: make another one active first. */
export async function deleteAiProvider(
  deps: AdminDeps,
  ctx: PlatformContext,
  id: string,
) {
  requirePlatformPermission(ctx, "platform.settings.manage");
  const row = await findProvider(deps, id);
  if (row.active)
    throw new AppError(
      "CONFLICT",
      "This is the active provider. Make another provider active first.",
    );
  await deps.db.$transaction(async (tx) => {
    await tx.aiProvider.delete({ where: { id } });
    await recordPlatformAudit(tx, ctx, {
      action: "platform.ai_provider_removed",
      entityType: "AiProvider",
      entityId: id,
      before: { label: row.label, baseUrl: row.baseUrl, model: row.model },
    });
  });
}

/**
 * Switches the Copilot to another provider with no pause: it must have passed its connection test.
 * The Copilot settings (on/off, per-gym rate, log retention) move over from the current one.
 */
export async function activateAiProvider(
  deps: AdminDeps,
  ctx: PlatformContext,
  id: string,
) {
  requirePlatformPermission(ctx, "platform.settings.manage");
  return deps.db.$transaction(async (tx) => {
    // One switch at a time, so exactly one provider ends up active.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('platform.ai_provider.active'))`;
    const target = await tx.aiProvider.findUnique({ where: { id } });
    if (!target)
      throw new AppError("NOT_FOUND", "That provider doesn't exist.");
    if (target.active) return { label: target.label, changed: false };
    if (target.lastTestOk !== true)
      throw new AppError(
        "CONFLICT",
        "Test this provider first: only a provider whose connection test passed can be made active.",
      );
    const current = await tx.aiProvider.findFirst({ where: { active: true } });
    await tx.aiProvider.updateMany({
      where: { active: true },
      data: { active: false, enabled: false },
    });
    await tx.aiProvider.update({
      where: { id },
      data: {
        active: true,
        enabled: current?.enabled ?? false,
        tenantRatePerMinute:
          current?.tenantRatePerMinute ?? target.tenantRatePerMinute,
        logRetentionDays: current?.logRetentionDays ?? target.logRetentionDays,
        updatedById: ctx.platformUserId,
      },
    });
    await recordPlatformAudit(tx, ctx, {
      action: "platform.ai_provider_activated",
      entityType: "AiProvider",
      entityId: id,
      before: current
        ? { label: current.label, model: current.model }
        : undefined,
      after: { label: target.label, model: target.model },
    });
    return { label: target.label, changed: true };
  });
}

/** The Copilot switch, per-gym rate and log retention (kept on the active provider). */
export async function updateCopilotSettings(
  deps: AdminDeps,
  ctx: PlatformContext,
  raw: unknown,
) {
  requirePlatformPermission(ctx, "platform.settings.manage");
  const input = parseInput(copilotSchema, raw);
  const active = await activeRow(deps.db);
  if (!active) throw new AppError("CONFLICT", "Add an AI provider first.");
  if (input.enabled && active.lastTestOk !== true)
    throw new AppError(
      "VALIDATION_FAILED",
      `Test ${active.label} first: the Copilot can only be switched on with a provider whose connection test passed.`,
      { fields: { enabled: ["Test the active provider first."] } },
    );
  await deps.db.$transaction(async (tx) => {
    await tx.aiProvider.update({
      where: { id: active.id },
      data: {
        enabled: input.enabled,
        tenantRatePerMinute: input.tenantRatePerMinute,
        logRetentionDays: input.logRetentionDays,
        updatedById: ctx.platformUserId,
      },
    });
    await recordPlatformAudit(tx, ctx, {
      action: "platform.copilot_settings_updated",
      entityType: "AiProvider",
      entityId: active.id,
      before: {
        enabled: active.enabled,
        tenantRatePerMinute: active.tenantRatePerMinute,
        logRetentionDays: active.logRetentionDays,
      },
      after: input,
    });
  });
}

/**
 * "Test connection" for one provider (default: the active one): a plain completion and a
 * tool-calling probe; stores the capability flags. A failing ACTIVE provider switches the Copilot off.
 */
export async function testAiProvider(
  deps: AdminDeps,
  ctx: PlatformContext,
  factory: AiClientFactory,
  providerId?: string,
) {
  requirePlatformPermission(ctx, "platform.settings.manage");
  const row = providerId
    ? await findProvider(deps, providerId)
    : await activeRow(deps.db);
  if (!row) throw new AppError("CONFLICT", "Save the provider settings first.");
  const apiKey = row.apiKeySealed
    ? deps.secrets.decrypt(row.apiKeySealed).toString("utf8")
    : "none";
  const result = await testAiConnection(
    factory({
      baseUrl: row.baseUrl,
      apiKey,
      model: row.model,
      timeoutMs: row.timeoutMs,
    }),
  );
  await deps.db.$transaction(async (tx) => {
    await tx.aiProvider.update({
      where: { id: row.id },
      data: {
        lastTestedAt: new Date(),
        lastTestOk: result.ok,
        lastTestMessage: result.message,
        supportsTools: result.supportsTools,
        // A failing active provider is switched off so gyms get a clear "not available" instead of errors.
        ...(result.ok || !row.active ? {} : { enabled: false }),
      },
    });
    await recordPlatformAudit(tx, ctx, {
      action: "platform.ai_provider_tested",
      entityType: "AiProvider",
      entityId: row.id,
      meta: {
        ok: result.ok,
        supportsTools: result.supportsTools,
        latencyMs: result.latencyMs,
      },
    });
  });
  return result;
}
