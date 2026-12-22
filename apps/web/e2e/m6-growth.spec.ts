import { fakeWebhooks, signMetaWebhook } from "@gym/integrations/whatsapp";
import { expect, test, type Page } from "@playwright/test";
import {
  createGrowthGym,
  endMembershipIn,
  growthRows,
  payMembership,
  runGrowthWorker,
  runScans,
  signIn,
} from "./fixtures";

// M6: connect a (fake) WABA → templates synced → audience → campaign → statuses from a signed
// webhook → attribution shows a renewal; then the expiry workflow messages a member once.
// No real WhatsApp message is ever sent (test provider).

test.skip(
  process.env.WHATSAPP_FAKE_ENABLED !== "true",
  "needs WHATSAPP_FAKE_ENABLED=true",
);

async function staffSignIn(
  page: Page,
  owner: { email: string; password: string },
) {
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(1);
}

test("WhatsApp campaign: connect, audience, send, delivery status, attribution; expiry workflow runs once", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const gym = await createGrowthGym();
  await staffSignIn(page, gym.owner);

  // 1. Manual Connect with the test provider; templates come in.
  await page.goto("/settings/whatsapp");
  await page.getByLabel("Provider").selectOption("FAKE");
  await page.getByLabel("WhatsApp Business Account ID").fill(gym.waba);
  await page.getByLabel("Phone number ID").fill(gym.phoneNumberId);
  await page
    .getByLabel("System-user access token")
    .fill("EAAG-e2e-test-provider-token");
  await page.getByRole("button", { name: "Check and connect" }).click();
  // The connect form folds away once connected; the account card shows the result.
  await expect(page.getByTestId("whatsapp-account")).toContainText(
    "6 approved of 7",
  );
  await expect(page.getByRole("cell", { name: /festive_offer/ })).toBeVisible();
  await expect(page.getByText("Coming soon")).toBeVisible();
  await noHorizontalScroll(page);

  // 2. An audience from the campaign tag.
  await page.goto("/campaigns/audiences/edit");
  await page.getByLabel("Name").fill("E2E tagged");
  await page.getByLabel("Tagged (any of)").fill(gym.tag);
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByTestId("segment-preview")).toContainText(
    /Match now\s*2/,
  );
  await expect(page.getByTestId("segment-preview")).toContainText(
    /Can get promotions\s*2/,
  );
  await page.getByRole("button", { name: "Save audience" }).click();
  await expect(page.getByText("Audience saved.")).toBeVisible();

  // 3. A campaign: template, variables, audience → confirm → launch.
  await page.goto("/campaigns");
  await page.getByLabel("Name").fill("E2E festive");
  await page.getByLabel("Tracking code").fill(`e2e-fest-${Date.now()}`);
  await page.getByRole("button", { name: "New campaign" }).click();
  await expect(page.getByText("Campaign created.")).toBeVisible();
  await page
    .getByLabel("Template")
    .selectOption({ label: "festive_offer (marketing)" });
  await page.getByRole("button", { name: "Use this template" }).click();
  await page.getByLabel("Audience").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText(/^Saved\. Check the numbers below/),
  ).toBeVisible();
  const launch = page.getByTestId("launch");
  await expect(launch).toContainText(/Recipients\s*2/);
  await expect(launch).toContainText(/Message type\s*marketing/);
  await launch.getByRole("checkbox").check();
  await launch.getByRole("button", { name: "Launch" }).click();
  await expect(page.getByText(/^Launched/)).toBeVisible();

  // 4. The worker sends; Meta reports one delivery (signed webhook to our endpoint).
  await runGrowthWorker(gym.tenantId);
  const sent = (await growthRows(gym.tenantId)).outbound.filter(
    (m) => m.purpose === "CAMPAIGN" && m.status === "SENT",
  );
  expect(sent).toHaveLength(2);
  const forged = fakeWebhooks.status({
    wabaId: gym.waba,
    phoneNumberId: gym.phoneNumberId,
    messageId: sent[0]!.providerMessageId!,
    status: "delivered",
  });
  expect(
    (
      await request.post("/api/webhooks/whatsapp", {
        data: forged,
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signMetaWebhook(forged, "wrong"),
        },
      })
    ).status(),
  ).toBe(401);
  const res = await request.post("/api/webhooks/whatsapp", {
    data: forged,
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": signMetaWebhook(
        forged,
        process.env.META_APP_SECRET!,
      ),
    },
  });
  expect(res.status()).toBe(200);
  await runGrowthWorker(gym.tenantId);
  await page.reload();
  const stats = page.getByTestId("campaign-stats");
  await expect(stats).toContainText(/Sent\s*2/);
  await expect(stats).toContainText(/Delivered\s*1/);

  // 5. A recipient renews: the campaign is credited (associated, not causal).
  await payMembership(gym.ctx, gym.members[0]!.id, gym.planId);
  await page.reload();
  await expect(page.getByTestId("attribution")).toContainText(
    /Renewed \/ bought\s*1/,
  );
  await noHorizontalScroll(page);

  // 6. Expiry workflow: install, switch on; a member 7 days from the end gets one reminder.
  await page.goto("/automations");
  await page
    .getByRole("button", { name: "Install (switched off)" })
    .first()
    .click();
  await expect(page.getByText(/^Installed, switched off/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Expiry reminder sequence" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Switch on" }).click();
  await expect(page.getByText(/^Switched on/)).toBeVisible();
  const membershipId = await payMembership(
    gym.ctx,
    gym.members[1]!.id,
    gym.planId,
  );
  await endMembershipIn(gym.tenantId, membershipId, 7);
  expect((await runScans(gym.tenantId)).started).toBe(1);
  expect((await runScans(gym.tenantId)).started).toBe(0);
  await runGrowthWorker(gym.tenantId);
  const rows = await growthRows(gym.tenantId);
  expect(rows.executions).toHaveLength(1);
  expect(rows.outbound.filter((m) => m.purpose === "AUTOMATION")).toHaveLength(
    1,
  );
  await page.reload();
  await expect(
    page.getByRole("cell", { name: gym.members[1]!.name }),
  ).toBeVisible();
  await expect(page.getByText(/waiting/).first()).toBeVisible();
});

test("visual workflow builder: build without JSON, check, save, switch on, it runs; edit saves a new version", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const gym = await createGrowthGym();
  await staffSignIn(page, gym.owner);
  await page.goto("/settings/whatsapp");
  await page.getByLabel("Provider").selectOption("FAKE");
  await page.getByLabel("WhatsApp Business Account ID").fill(gym.waba);
  await page.getByLabel("Phone number ID").fill(gym.phoneNumberId);
  await page
    .getByLabel("System-user access token")
    .fill("EAAG-e2e-test-provider-token");
  await page.getByRole("button", { name: "Check and connect" }).click();
  await expect(page.getByTestId("whatsapp-account")).toContainText(
    "6 approved of 7",
  );

  await page.goto("/automations");
  await page.getByRole("link", { name: "New workflow" }).click();
  const builder = page.getByTestId("workflow-builder");
  await expect(builder).toBeVisible();
  // Nothing to type as code.
  await expect(page.getByLabel(/JSON/)).toHaveCount(0);
  await expect(page.getByText('"trigger"')).toHaveCount(0);

  await page.getByLabel("Workflow name").fill("E2E welcome");
  await page
    .getByLabel("Trigger")
    .selectOption({ label: "A membership starts (purchase or renewal)" });
  await page.getByLabel("Add a condition").selectOption({ label: "Plan is…" });
  await page.getByRole("checkbox", { name: "E2E Monthly" }).check();

  // Saving an empty workflow says what's missing, in words.
  await page.getByRole("button", { name: "Save workflow" }).click();
  await expect(page.getByText("Fix these to save:")).toBeVisible();
  await expect(page.getByText("Steps: Add at least one step.")).toBeVisible();

  // 1. WhatsApp template, placeholders filled by picking.
  await page.getByRole("button", { name: /^Send WhatsApp template/ }).click();
  await page
    .getByLabel("Template", { exact: true })
    .selectOption({ label: "membership_renewal_reminder (utility, en)" });
  await page
    .getByLabel("Fill {{1}} with")
    .selectOption({ label: "First name" });
  await page
    .getByLabel("Fill {{2}} with")
    .selectOption({ label: "Plan name (current or last)" });
  await page
    .getByLabel("Fill {{3}} with")
    .selectOption({ label: "Membership end date" });
  await expect(page.getByTestId("template-preview")).toContainText(
    "Hi [First name], your [Plan name (current or last)] membership ends on [Membership end date].",
  );

  // 2. A wait at the end isn't allowed.
  await page.getByRole("button", { name: /^Wait/ }).click();
  await page.getByRole("button", { name: "Save workflow" }).click();
  await expect(page.getByText(/can't end with a wait/).first()).toBeVisible();

  // 3. An owner alert, with a detail inserted; then the wait goes.
  await page.getByRole("button", { name: /^Alert the owners/ }).click();
  await page.getByLabel("Message", { exact: true }).fill("Welcome sent to");
  await page
    .getByLabel("Message: insert a detail")
    .selectOption({ label: "First name" });
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(
    "Welcome sent to {{first_name}}",
  );
  await page.getByRole("button", { name: "Remove step 2" }).click();
  const summary = page.getByTestId("builder-summary");
  await expect(summary).toContainText("A membership starts");
  await expect(summary).toContainText("Plan is E2E Monthly");
  await expect(summary).toContainText(
    "Send WhatsApp “membership_renewal_reminder”",
  );
  await expect(summary).toContainText("Ready to save.");

  // Who it would have reached (nothing sent).
  await page
    .getByRole("button", { name: "Check who it would have reached" })
    .click();
  await expect(page.getByTestId("builder-preview")).toContainText(
    "Would have started",
  );
  await noHorizontalScroll(page);

  await page.getByRole("button", { name: "Save workflow" }).click();
  await expect(page.getByText(/^Saved as version 1/)).toBeVisible();
  const card = page.getByTestId("workflow-summary");
  await expect(card).toContainText("Plan is E2E Monthly");
  await expect(card).toContainText(
    "Send WhatsApp “membership_renewal_reminder”",
  );
  await expect(card).toContainText("Alert the owners (app and email)");
  await page.getByRole("button", { name: "Switch on" }).click();
  await expect(page.getByText(/^Switched on/)).toBeVisible();

  // It runs: a membership starts → one WhatsApp (test provider) from the automation.
  await payMembership(gym.ctx, gym.members[0]!.id, gym.planId);
  await runGrowthWorker(gym.tenantId);
  const rows = await growthRows(gym.tenantId);
  expect(rows.executions).toHaveLength(1);
  expect(
    rows.outbound.filter(
      (m) => m.purpose === "AUTOMATION" && m.status === "SENT",
    ),
  ).toHaveLength(1);
  await page.reload();
  await expect(
    page.getByRole("cell", { name: gym.members[0]!.name }),
  ).toBeVisible();
  // Step details are a desktop column (phones show who and the status).
  if (!test.info().project.name.includes("mobile"))
    await expect(
      page.getByText(/1\. Send WhatsApp template: done/),
    ).toBeVisible();

  // Edit opens the builder filled in; saving makes version 2.
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByLabel("Template", { exact: true })).toHaveValue(
    /[0-9a-f-]{36}/,
  );
  await expect(page.getByLabel("Fill {{1}} with")).toHaveValue("first_name");
  await page.getByLabel("Workflow name").fill("E2E welcome v2");
  await page.getByRole("button", { name: "Save new version" }).click();
  await expect(page.getByText(/^Saved as version 2/)).toBeVisible();
});

test("growth screens load for the owner without sideways scrolling", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const gym = await createGrowthGym();
  await staffSignIn(page, gym.owner);
  for (const path of [
    "/inbox",
    "/campaigns",
    "/campaigns/audiences",
    "/automations",
    "/automations/new",
    "/automations/approvals",
    "/retention",
    "/retention/rules",
    "/settings/whatsapp",
    "/settings/whatsapp/guide",
  ]) {
    await page.goto(path);
    await expect(page.locator("h1").first(), path).toBeVisible();
    await noHorizontalScroll(page).catch((err: unknown) => {
      throw new Error(`${path}: ${String(err)}`);
    });
  }
});
