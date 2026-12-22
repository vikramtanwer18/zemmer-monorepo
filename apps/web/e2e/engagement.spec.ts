import { expect, test } from "@playwright/test";
import { createFitnessGym, signIn, memberSignIn } from "./fixtures";

test("staff publish news and start a challenge, member gets one invite and joins", async ({
  page,
  browser,
}) => {
  test.setTimeout(240000);
  const gym = await createFitnessGym(200);
  await signIn(page, gym.owner.email, gym.owner.password);
  await expect(page.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
  await page.goto("/engagement");
  await page.locator('[name="title"]').fill("Weekend news");
  await page.locator('[name="body"]').fill("Join our weekend challenge.");
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(
    page.getByText("Weekend news", { exact: true }).first(),
  ).toBeVisible();
  await page.goto("/engagement/challenges");
  const date = (offset: number) =>
    new Date(Date.now() + 86400000 * offset).toISOString().slice(0, 10);
  for (const [key, value] of Object.entries({
    name: "Weekend challenge",
    target: "2",
    startsOn: date(-1),
    endsOn: date(7),
  }))
    await page.locator('[name="' + key + '"]').fill(value);
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByRole("button", { name: "Notify members" }).click();
  await expect(page.getByText(/0 new in-app invitation/)).toBeVisible();
  const member = await browser.newPage({
    baseURL: test.info().project.use.baseURL,
    viewport: page.viewportSize(),
  });
  try {
    await memberSignIn(member, gym.member.email, gym.member.password);
    await member.goto("/m/notifications");
    await expect(
      member.getByText("Weekend news", { exact: true }),
    ).toBeVisible();
    await member
      .getByText("New challenge: Weekend challenge", { exact: true })
      .click();
    await expect(member).toHaveURL(/\/m\/rewards/);
    const challenge = member.getByTestId("challenge");
    await challenge.locator('[name="displayName"]').fill("Rocket");
    await challenge.getByRole("button", { name: "Join" }).click();
    await expect(
      challenge.getByRole("button", { name: /Leave/ }),
    ).toBeVisible();
    await page.goto("/engagement/rewards");
    await page.locator('[name="rewardVisitWeeklyCap"]').fill("4");
    await page
      .getByRole("button", { name: "Save", exact: true })
      .first()
      .click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator('[name="rewardVisitWeeklyCap"]')).toHaveValue(
      "4",
    );
    await page.locator('[name="name"]').fill("Gym bottle");
    await page.locator('[name="pointsCost"]').fill("150");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator('[name="perkId"]')).toHaveCount(1);
    await member.reload();
    await member.getByRole("button", { name: "Get it" }).click();
    await expect(member.getByText(/Requested. Collect it/)).toBeVisible();
    await page.goto("/engagement/redemptions");
    await page
      .getByRole("button", { name: "Handed over", exact: true })
      .click();
    await expect(page.getByText("Marked as handed over.")).toBeVisible();
    await expect(page.getByText("Nothing waiting")).toBeVisible();
    await page.goto("/engagement/referrals");
    await expect(page.getByText("No referrals yet")).toBeVisible();
  } finally {
    await member.close();
  }
});
