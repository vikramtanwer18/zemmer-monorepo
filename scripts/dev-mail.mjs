#!/usr/bin/env node
/**
 * Local inbox for emails that weren't sent for real (replaces Mailpit): mail to test addresses
 * (e.g. owner@irontemple.test) in development, and everything when EMAIL_PROVIDER=file (e2e).
 * Real addresses go through Resend and are not here.
 *
 *   pnpm dev:mail                          # the 10 latest, plus the newest one in full
 *   pnpm dev:mail owner@irontemple.test    # the newest email to that address, in full
 *   pnpm dev:mail -- --clear               # delete the captured emails
 */
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = process.env.EMAIL_FILE_DIR || path.join(root, ".dev-mail");
const args = process.argv.slice(2).filter((a) => a !== "--");

if (args.includes("--clear")) {
  rmSync(dir, { recursive: true, force: true });
  console.log(`Cleared ${dir}`);
  process.exit(0);
}

const mails = existsSync(dir)
  ? readdirSync(dir)
      .filter((n) => n.endsWith(".json"))
      .map((n) => {
        try {
          return JSON.parse(readFileSync(path.join(dir, n), "utf8"));
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  : [];

const to = args.find((a) => a.includes("@"))?.toLowerCase();
const list = to ? mails.filter((m) => m.to.toLowerCase() === to) : mails;
if (!list.length) {
  console.log(
    to ? `No captured email to ${to}.` : `No captured emails yet (${dir}).`,
  );
  process.exit(0);
}
if (!to) {
  for (const m of list.slice(0, 10))
    console.log(
      `${m.createdAt.replace("T", " ").slice(0, 19)}  ${m.to}  —  ${m.subject}`,
    );
  console.log("");
}
const newest = list[0];
console.log(
  `To: ${newest.to}\nSubject: ${newest.subject}\nAt: ${newest.createdAt}\n\n${newest.text}`,
);
