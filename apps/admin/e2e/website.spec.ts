import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createPlatformAdmin, signInWithOtp } from "./fixtures";

// Marketing website → platform console (2026-12-25): the website posts leads and page views with
// WEBSITE_INGEST_KEY; operators see them under "Website leads" and "Website visitors".

const KEY = process.env.WEBSITE_INGEST_KEY ?? "";
const auth = { authorization: `Bearer ${KEY}` };
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

test.skip(!KEY, "WEBSITE_INGEST_KEY is not set");

test("website ingest refuses a wrong key and bad input", async ({
  request,
}) => {
  const wrong = await request.post("/api/public/v1/website/visits", {
    headers: { authorization: "Bearer not-the-key" },
    data: { path: "/" },
  });
  expect(wrong.status()).toBe(401);
  const bad = await request.post("/api/public/v1/website/leads", {
    headers: auth,
    data: { interest: "demo", email: "not-an-email" },
  });
  expect(bad.status()).toBe(422);
  expect(JSON.stringify(await bad.json())).not.toContain("not-an-email");
});

test("a demo request and visits from the website show up in the console; status can be changed", async ({
  page,
  request,
}) => {
  const gym = `E2E Gym ${randomUUID().slice(0, 6)}`;
  const lead = await request.post("/api/public/v1/website/leads", {
    headers: { ...auth, "idempotency-key": `e2e-${randomUUID()}` },
    data: {
      interest: "demo",
      name: "E2E Website Lead",
      phone: "+919820041234",
      email: `website-lead-${randomUUID().slice(0, 6)}@example.com`,
      gymName: gym,
      city: "Pune",
      branches: "2-3",
      approxMembers: "300-1000",
      preferredSlot: "evening",
      consent: {
        text: "I agree to be contacted about Zemmer.",
        at: new Date().toISOString(),
      },
      sourcePage: "/demo",
      utm: { source: "google", campaign: "e2e" },
      visitor: {
        userAgent: ANDROID,
        ip: "198.51.100.77",
        country: "IN",
        region: "MH",
        city: "Pune",
      },
    },
  });
  expect(lead.status()).toBe(201);
  const visit = await request.post("/api/public/v1/website/visits", {
    headers: auth,
    data: {
      path: "/pricing",
      referrer: "https://www.instagram.com/",
      visitor: {
        userAgent: ANDROID,
        ip: "198.51.100.77",
        country: "IN",
        region: "MH",
        city: "Pune",
      },
    },
  });
  expect(await visit.json()).toEqual({ recorded: true });

  const admin = await createPlatformAdmin();
  await signInWithOtp(page, admin.email, admin.password);
  await page.getByRole("link", { name: "Website leads" }).first().click();
  await expect(page).toHaveURL(/\/website\/leads$/);
  await page.getByLabel("Search").fill(gym);
  await page.getByRole("button", { name: "Apply" }).click();
  await page.getByRole("link", { name: /E2E Website Lead/ }).click();

  await expect(
    page.getByRole("heading", { name: "E2E Website Lead" }),
  ).toBeVisible();
  await expect(page.getByText("2–3 branches")).toBeVisible();
  await expect(page.getByText("Pune, MH, India")).toBeVisible();
  await expect(page.getByText("Mobile · Android · Chrome")).toBeVisible();
  await page.getByLabel("Status").selectOption("DEMO_BOOKED");
  await page.getByLabel("Notes").fill("Demo on Monday 5 pm");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Demo booked").first()).toBeVisible();

  await page.getByRole("link", { name: "Website visitors" }).first().click();
  await expect(page.getByText("Visitors per day")).toBeVisible();
  await expect(
    page.getByRole("img", { name: /Visitors per day/ }),
  ).toBeVisible();
  const cities = page
    .locator("div", { has: page.getByText("Cities", { exact: true }) })
    .last();
  await expect(cities.getByText("Pune, MH (IN)")).toBeVisible();
  await expect(page.getByText("instagram.com").first()).toBeVisible();
  await page.getByRole("link", { name: "Last 7 days" }).click();
  await expect(page).toHaveURL(/days=7/);
});
