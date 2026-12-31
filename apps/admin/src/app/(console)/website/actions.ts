"use server";

import { formDataToObject } from "@gym/core/validation";
import { updateWebsiteLead } from "@gym/core/website";
import type { FormActionResult } from "@gym/ui";
import { formAction } from "@/lib/action";
import { services } from "@/lib/services";
import { getPlatformContext } from "@/lib/session";

export async function updateWebsiteLeadAction(
  _: FormActionResult | null,
  form: FormData,
): Promise<FormActionResult> {
  return formAction(
    async () =>
      updateWebsiteLead(
        services().db,
        await getPlatformContext(),
        formDataToObject(form),
      ),
    "Saved.",
  );
}
