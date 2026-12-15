import { cachedEnv, envFingerprint } from "@gym/env";
import {
  describeSendError,
  MemoryEmailSender,
  reportSendFailures,
  type EmailSender,
} from "@gym/integrations/email";
import { afterEach, describe, expect, it } from "vitest";

// Why: a dev server kept emailing through the removed Mailpit after .env switched to Resend
// (env and services were cached for the whole process), and the failure only showed as
// "AggregateError". These pin the two fixes.

describe("environment reload in development", () => {
  const key = "GYM_TEST_RELOAD_FLAG";
  afterEach(() => {
    delete process.env[key];
  });

  it("re-validates after the environment changes, and caches otherwise", () => {
    let loads = 0;
    const getEnv = cachedEnv(() => ({ n: ++loads, flag: process.env[key] }));
    process.env[key] = "smtp";
    const first = getEnv();
    expect(getEnv()).toBe(first); // unchanged: the same object, so services stay cached
    process.env[key] = "resend";
    const second = getEnv();
    expect(second).not.toBe(first);
    expect(second).toMatchObject({ n: 2, flag: "resend" });
  });

  it("ignores Next.js's own per-process keys", () => {
    expect(
      envFingerprint({ A: "1", NEXT_RUNTIME: "nodejs", __NEXT_X: "y" }),
    ).toBe(envFingerprint({ A: "1" }));
    expect(envFingerprint({ A: "1" })).not.toBe(envFingerprint({ A: "2" }));
  });
});

describe("failed sends are reported", () => {
  it("names each cause of an AggregateError and rethrows", async () => {
    const failing: EmailSender = {
      async send() {
        throw new AggregateError(
          [
            new Error("connect ECONNREFUSED ::1:1025"),
            new Error("connect ECONNREFUSED 127.0.0.1:1025"),
          ],
          "",
        );
      },
    };
    const reported: string[] = [];
    const sender = reportSendFailures(failing, (err) =>
      reported.push(describeSendError(err)),
    );
    await expect(
      sender.send({ to: "a@zemmer.in", subject: "s", html: "", text: "" }),
    ).rejects.toBeInstanceOf(AggregateError);
    expect(reported).toEqual([
      "connect ECONNREFUSED ::1:1025; connect ECONNREFUSED 127.0.0.1:1025",
    ]);
  });

  it("passes successful sends through untouched", async () => {
    const inner = new MemoryEmailSender();
    let failures = 0;
    await reportSendFailures(inner, () => failures++).send({
      to: "a@zemmer.in",
      subject: "s",
      html: "",
      text: "",
    });
    expect(inner.sent).toHaveLength(1);
    expect(failures).toBe(0);
  });
});
