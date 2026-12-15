import "server-only";
import { isAPIError } from "better-auth/api";

/** The page where a new account enters its emailed 6-digit code. */
export function verifyEmailPath(email: string, next: string): string {
  return `/verify-email?${new URLSearchParams({ email, next })}`;
}

/** Better Auth refused a sign-in because the email isn't verified (it has emailed a new code). */
export function isEmailNotVerified(err: unknown): boolean {
  return (
    isAPIError(err) &&
    (err.body as { code?: string } | undefined)?.code === "EMAIL_NOT_VERIFIED"
  );
}
