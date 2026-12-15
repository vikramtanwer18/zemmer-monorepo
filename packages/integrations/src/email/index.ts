import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SendEmailCommand, SESv2Client } from "@aws-sdk/client-sesv2";
import nodemailer from "nodemailer";

export * from "./templates";

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Same key = the provider sends it once (Resend keeps keys for 24 h). Use a stable id, e.g. a notification id. */
  idempotencyKey?: string;
};

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

export type EmailConfig =
  | { provider: "smtp"; from: string; host: string; port: number }
  | { provider: "ses"; from: string; region: string }
  | { provider: "memory"; from: string }
  | {
      provider: "resend";
      from: string;
      apiKey: string;
      replyTo?: string | null;
      /** Outside production: where mail to test addresses is written instead (demo logins). */
      captureDir?: string | null;
    }
  | { provider: "file"; from: string; dir: string };

/** SMTP: any SMTP server (optional; Resend is the default provider). */
export class SmtpEmailSender implements EmailSender {
  private readonly transport;

  constructor(
    private readonly config: { from: string; host: string; port: number },
  ) {
    this.transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: false,
    });
  }

  async send(message: EmailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.config.from, ...message });
  }
}

/** AWS SES v2 for production (D-06). Credentials come from the instance role / environment. */
export class SesEmailSender implements EmailSender {
  private readonly client: SESv2Client;

  constructor(private readonly config: { from: string; region: string }) {
    this.client = new SESv2Client({ region: config.region });
  }

  async send(message: EmailMessage): Promise<void> {
    await this.client.send(
      new SendEmailCommand({
        FromEmailAddress: this.config.from,
        Destination: { ToAddresses: [message.to] },
        Content: {
          Simple: {
            Subject: { Data: message.subject, Charset: "UTF-8" },
            Body: {
              Html: { Data: message.html, Charset: "UTF-8" },
              Text: { Data: message.text, Charset: "UTF-8" },
            },
          },
        },
      }),
    );
  }
}

/** The provider refused or failed a message. Never carries the API key or the message body. */
export class EmailProviderError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    /** 429 and 5xx: worth retrying later. */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "EmailProviderError";
  }
}

/**
 * Resend (https://resend.com) over its HTTP API: POST /emails with a Bearer key. The sender
 * domain must be verified in Resend. The key is never logged or put in errors.
 */
export class ResendEmailSender implements EmailSender {
  static readonly endpoint = "https://api.resend.com/emails";

  constructor(
    private readonly config: {
      from: string;
      apiKey: string;
      replyTo?: string | null;
      captureDir?: string | null;
    },
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    // Test and example addresses (e2e fixtures, demo data) are never sent for real: they would
    // bounce and hurt the sender reputation. RFC 2606 / 6761 reserved names.
    // In development they are captured to a local folder instead (demo accounts can still sign in:
    // `pnpm dev:mail` shows them).
    if (isReservedAddress(message.to)) {
      if (this.config.captureDir)
        await new FileEmailSender({
          from: this.config.from,
          dir: this.config.captureDir,
        }).send(message);
      return;
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.config.apiKey}`,
      "Content-Type": "application/json",
    };
    if (message.idempotencyKey)
      headers["Idempotency-Key"] = message.idempotencyKey.slice(0, 256);
    let res: Response;
    try {
      res = await this.fetchImpl(ResendEmailSender.endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          from: this.config.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
          ...(this.config.replyTo ? { reply_to: this.config.replyTo } : {}),
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new EmailProviderError("Couldn't reach Resend.", null, true);
    }
    if (res.ok) return;
    let reason = "";
    try {
      const body = (await res.json()) as { name?: string; message?: string };
      reason = [body.name, body.message]
        .filter(Boolean)
        .join(": ")
        .slice(0, 300);
    } catch {
      // no JSON body
    }
    throw new EmailProviderError(
      `Resend refused the email (HTTP ${res.status})${reason ? `: ${reason}` : ""}`,
      res.status,
      res.status === 429 || res.status >= 500,
    );
  }
}

const RESERVED_TLDS = new Set([
  "test",
  "example",
  "invalid",
  "localhost",
  "local",
]);
const RESERVED_DOMAINS = new Set(["example.com", "example.net", "example.org"]);

/** True for addresses on reserved test/example domains (never delivered by a real provider). */
export function isReservedAddress(address: string): boolean {
  const domain = address.trim().toLowerCase().split("@").pop() ?? "";
  const tld = domain.split(".").pop() ?? "";
  return (
    !domain ||
    RESERVED_TLDS.has(tld) ||
    RESERVED_DOMAINS.has(domain) ||
    [...RESERVED_DOMAINS].some((d) => domain.endsWith(`.${d}`))
  );
}

/** The monorepo root (the folder with pnpm-workspace.yaml), else the current folder. */
function repoRoot(start = process.cwd()): string {
  let dir = start;
  for (;;) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return start;
    dir = up;
  }
}

/** Where the file provider writes and the e2e helpers read: EMAIL_FILE_DIR, else <repo>/.dev-mail. */
export function defaultMailDir(): string {
  return process.env.EMAIL_FILE_DIR || path.join(repoRoot(), ".dev-mail");
}

/**
 * Capture provider for automated tests (replaces Mailpit): each message becomes a JSON file in a
 * git-ignored folder that the Playwright helpers read. Nothing leaves the machine. Refused in
 * production by the env schema.
 */
export class FileEmailSender implements EmailSender {
  constructor(private readonly config: { from: string; dir: string }) {}

  async send(message: EmailMessage): Promise<void> {
    mkdirSync(this.config.dir, { recursive: true });
    const createdAt = new Date().toISOString();
    const name = `${createdAt.replace(/[:.]/g, "-")}-${randomBytes(4).toString("hex")}.json`;
    writeFileSync(
      path.join(this.config.dir, name),
      JSON.stringify({
        from: this.config.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        createdAt,
      }),
    );
  }
}

/** Keeps messages in memory. Tests read `sent`; nothing leaves the process. */
export class MemoryEmailSender implements EmailSender {
  readonly sent: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  }

  /** The most recent message to `to`, if any. */
  lastTo(to: string): EmailMessage | undefined {
    return [...this.sent].reverse().find((m) => m.to === to);
  }
}

/** One line for logs: an AggregateError (e.g. "connect ECONNREFUSED" on IPv4 + IPv6) lists its causes. */
export function describeSendError(err: unknown): string {
  if (err instanceof AggregateError && err.errors.length)
    return err.errors.map(describeSendError).join("; ");
  return err instanceof Error ? err.message || err.name : String(err);
}

/**
 * Reports every failed send, then rethrows. Better Auth sends its emails in the background and
 * only logs "Failed to run background task: AggregateError", which hides why the email didn't go.
 */
export function reportSendFailures(
  sender: EmailSender,
  onFailure: (err: unknown, message: EmailMessage) => void,
): EmailSender {
  return {
    async send(message) {
      try {
        await sender.send(message);
      } catch (err) {
        onFailure(err, message);
        throw err;
      }
    },
  };
}

export function createEmailSender(config: EmailConfig): EmailSender {
  switch (config.provider) {
    case "smtp":
      return new SmtpEmailSender(config);
    case "ses":
      return new SesEmailSender(config);
    case "memory":
      return new MemoryEmailSender();
    case "resend":
      return new ResendEmailSender(config);
    case "file":
      return new FileEmailSender(config);
  }
}

/** The validated email settings every app has (see @gym/env emailSchema). */
export type EmailEnv = {
  EMAIL_PROVIDER: "smtp" | "ses" | "memory" | "resend" | "file";
  EMAIL_FILE_DIR?: string;
  EMAIL_FROM: string;
  SMTP_HOST?: string;
  SMTP_PORT?: number;
  SES_REGION?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  PLATFORM_SUPPORT_EMAIL?: string;
};

/** One place that turns env into a sender config (web, admin and worker all use it). */
export function emailConfigFromEnv(
  env: EmailEnv,
  fallbackRegion?: string,
): EmailConfig {
  switch (env.EMAIL_PROVIDER) {
    case "resend":
      return {
        provider: "resend",
        from: env.RESEND_FROM_EMAIL || env.EMAIL_FROM,
        apiKey: env.RESEND_API_KEY ?? "",
        replyTo: env.PLATFORM_SUPPORT_EMAIL || null,
        captureDir:
          process.env.NODE_ENV === "production"
            ? null
            : env.EMAIL_FILE_DIR || defaultMailDir(),
      };
    case "ses":
      return {
        provider: "ses",
        from: env.EMAIL_FROM,
        region: env.SES_REGION ?? fallbackRegion ?? "ap-south-1",
      };
    case "memory":
      return { provider: "memory", from: env.EMAIL_FROM };
    case "file":
      return {
        provider: "file",
        from: env.EMAIL_FROM,
        dir: env.EMAIL_FILE_DIR || defaultMailDir(),
      };
    case "smtp":
      return {
        provider: "smtp",
        from: env.EMAIL_FROM,
        host: env.SMTP_HOST ?? "localhost",
        port: env.SMTP_PORT ?? 1025,
      };
  }
}
