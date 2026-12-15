import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createEmailSender,
  emailConfigFromEnv,
  EmailProviderError,
  isReservedAddress,
  ResendEmailSender,
} from "../src/email";

// Nothing here reaches Resend: every test passes a fake fetch.

function fakeFetch(status: number, body: unknown = { id: "email_1" }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const message = {
  to: "owner@zemmer.in",
  subject: "Your code",
  html: "<p>123456</p>",
  text: "123456",
  idempotencyKey: "notif-1",
};

describe("Resend email sender", () => {
  it("posts the message with the key, sender, reply-to and idempotency key", async () => {
    const f = fakeFetch(200);
    await new ResendEmailSender(
      {
        from: "Zemmer <noreply@zemmer.in>",
        apiKey: "re_test_key",
        replyTo: "support@zemmer.in",
      },
      f.impl,
    ).send(message);
    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer re_test_key",
      "Idempotency-Key": "notif-1",
    });
    expect(JSON.parse(String(init.body))).toEqual({
      from: "Zemmer <noreply@zemmer.in>",
      to: ["owner@zemmer.in"],
      subject: "Your code",
      html: "<p>123456</p>",
      text: "123456",
      reply_to: "support@zemmer.in",
    });
  });

  it("maps refusals to errors without the key; 429/5xx are retryable", async () => {
    const bad = fakeFetch(422, {
      name: "validation_error",
      message: "Invalid `to` field.",
    });
    const err = await new ResendEmailSender(
      { from: "a@zemmer.in", apiKey: "re_secret_123" },
      bad.impl,
    )
      .send(message)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EmailProviderError);
    expect((err as EmailProviderError).message).toBe(
      "Resend refused the email (HTTP 422): validation_error: Invalid `to` field.",
    );
    expect((err as EmailProviderError).retryable).toBe(false);
    expect(String((err as Error).message)).not.toContain("re_secret_123");
    const busy = await new ResendEmailSender(
      { from: "a@zemmer.in", apiKey: "k" },
      fakeFetch(429).impl,
    )
      .send(message)
      .catch((e: unknown) => e);
    expect((busy as EmailProviderError).retryable).toBe(true);
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const net = await new ResendEmailSender(
      { from: "a@zemmer.in", apiKey: "k" },
      down,
    )
      .send(message)
      .catch((e: unknown) => e);
    expect(net).toMatchObject({
      message: "Couldn't reach Resend.",
      retryable: true,
    });
  });

  it("never sends to reserved test/example domains (e2e fixtures, demo data)", async () => {
    const f = fakeFetch(200);
    const sender = new ResendEmailSender(
      { from: "a@zemmer.in", apiKey: "k" },
      f.impl,
    );
    for (const to of [
      "owner-1-ab@e2e.test",
      "x@example.com",
      "y@mail.example.org",
      "z@gym.local",
      "q@foo.invalid",
      "w@localhost",
    ])
      await sender.send({ ...message, to });
    expect(f.calls).toHaveLength(0);
    // Outside production they are written to the capture folder instead (demo logins).
    const dir = mkdtempSync(path.join(tmpdir(), "cap-"));
    try {
      await new ResendEmailSender(
        { from: "a@zemmer.in", apiKey: "k", captureDir: dir },
        f.impl,
      ).send({ ...message, to: "owner@irontemple.test" });
      expect(f.calls).toHaveLength(0);
      expect(readdirSync(dir)).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(isReservedAddress("someone@gmail.com")).toBe(false);
    expect(isReservedAddress("owner@zemmer.in")).toBe(false);
    expect(isReservedAddress("me@examples.com")).toBe(false);
  });
});

describe("email config and the test capture provider", () => {
  it("builds the Resend config from env (RESEND_FROM_EMAIL wins, support address as reply-to)", () => {
    expect(
      emailConfigFromEnv({
        EMAIL_PROVIDER: "resend",
        EMAIL_FROM: "Fallback <x@zemmer.in>",
        RESEND_API_KEY: "re_k",
        RESEND_FROM_EMAIL: "Zemmer <noreply@zemmer.in>",
        PLATFORM_SUPPORT_EMAIL: "support@zemmer.in",
      }),
    ).toMatchObject({
      provider: "resend",
      from: "Zemmer <noreply@zemmer.in>",
      apiKey: "re_k",
      replyTo: "support@zemmer.in",
    });
  });

  it("file provider writes one JSON file per message (what the e2e helpers read)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mail-"));
    try {
      const sender = createEmailSender(
        emailConfigFromEnv({
          EMAIL_PROVIDER: "file",
          EMAIL_FROM: "t@zemmer.in",
          EMAIL_FILE_DIR: dir,
        }),
      );
      await sender.send(message);
      const files = readdirSync(dir);
      expect(files).toHaveLength(1);
      expect(
        JSON.parse(readFileSync(path.join(dir, files[0]!), "utf8")),
      ).toMatchObject({
        to: "owner@zemmer.in",
        subject: "Your code",
        text: "123456",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
