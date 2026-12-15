import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { config as loadDotenv } from "dotenv";

// Fixtures write to the development database (root .env). Emails are captured to <repo>/.dev-mail by
// the server under test (EMAIL_PROVIDER=file) and read by the helpers: e2e never sends real email.
loadDotenv({
  path: path.resolve(import.meta.dirname, "../../.env"),
  quiet: true,
});

// E2E_BASE_URL points the tests at another running server (e.g. a build on a spare port).
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    { name: "desktop-chrome", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    // Runs the built app; `turbo run test:e2e` builds first.
    command: "pnpm start",
    // Turns on the /ui design-system showcase for the accessibility check.
    // Tests never call a real AI provider (and never spend its credit): the deterministic fake.
    env: { UI_SHOWCASE: "1", EMAIL_PROVIDER: "file", AI_FAKE_ENABLED: "true" },
    url: `${baseURL}/api/health`,
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
});
