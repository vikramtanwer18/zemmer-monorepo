"use server";

import {
  activateAiProvider,
  createAiProvider,
  deleteAiProvider,
  testAiProvider,
  updateAiProvider,
  updateCopilotSettings,
} from "@gym/core/copilot";
import { formDataToObject } from "@gym/core/validation";
import { createOpenAiClient } from "@gym/integrations/ai";
import type { FormActionResult } from "@gym/ui";
import { redirect } from "next/navigation";
import { z } from "zod";
import { formAction, runAction } from "@/lib/action";
import { services } from "@/lib/services";
import { getPlatformContext } from "@/lib/session";

function aiDeps() {
  const s = services();
  return { ...s.deps, secrets: s.billing.secrets };
}

const providerId = (form: FormData) =>
  z.string().min(1).max(64).parse(form.get("providerId"));

/** The Copilot switch, per-gym rate and log retention (on the active provider). */
export async function updateCopilotSettingsAction(
  _: FormActionResult | null,
  form: FormData,
): Promise<FormActionResult> {
  return formAction(async () => {
    await updateCopilotSettings(
      aiDeps(),
      await getPlatformContext(),
      formDataToObject(form),
    );
  }, "Copilot settings saved.");
}

/** Adds a provider (not active unless it's the first): test it, then make it active. */
export async function createAiProviderAction(
  _: FormActionResult | null,
  form: FormData,
): Promise<FormActionResult> {
  let first = false;
  const result = await formAction(async () => {
    first = (
      await createAiProvider(
        aiDeps(),
        await getPlatformContext(),
        formDataToObject(form),
      )
    ).active;
  });
  if (!result.ok) return result;
  return {
    ok: true,
    message: first
      ? "Provider added and active (it's the first). Test it, then switch the Copilot on."
      : "Provider added. Test it, then make it active.",
  };
}

export async function updateAiProviderAction(
  _: FormActionResult | null,
  form: FormData,
): Promise<FormActionResult> {
  let outcome = { connectionChanged: false, copilotSwitchedOff: false };
  const result = await formAction(async () => {
    outcome = await updateAiProvider(
      aiDeps(),
      await getPlatformContext(),
      providerId(form),
      formDataToObject(form),
    );
  });
  if (!result.ok) return result;
  return {
    ok: true,
    message: outcome.copilotSwitchedOff
      ? "Saved. The connection changed, so the Copilot is off until this provider passes its test."
      : outcome.connectionChanged
        ? "Saved. The connection changed: test it again."
        : "Saved.",
  };
}

/** Calls the provider (a tiny completion + a tool-calling probe) and records what it supports. */
export async function testAiProviderAction(
  _: FormActionResult | null,
  form: FormData,
): Promise<FormActionResult> {
  let test: { ok: boolean; message: string } = { ok: false, message: "" };
  const result = await formAction(async () => {
    test = await testAiProvider(
      aiDeps(),
      await getPlatformContext(),
      createOpenAiClient,
      providerId(form),
    );
  });
  if (!result.ok) return result;
  return test.ok
    ? { ok: true, message: test.message }
    : { ok: false, error: { code: "PROVIDER_ERROR", message: test.message } };
}

export async function activateAiProviderAction(
  _: FormActionResult | null,
  form: FormData,
): Promise<FormActionResult> {
  const result = await runAction(async () =>
    activateAiProvider(aiDeps(), await getPlatformContext(), providerId(form)),
  );
  if (!result.ok) return result;
  return formAction(
    async () => undefined,
    `${result.data.label} is now the active provider. The Copilot switched over with its settings.`,
  );
}

/** From the confirm dialog: back to the page with a notice. */
export async function deleteAiProviderAction(form: FormData) {
  const result = await runAction(async () =>
    deleteAiProvider(aiDeps(), await getPlatformContext(), providerId(form)),
  );
  redirect(
    `/ai?${new URLSearchParams(
      result.ok
        ? { notice: "Provider removed." }
        : { error: result.error.message.slice(0, 200) },
    )}`,
  );
}
