import { redirect } from "next/navigation";
import { safeNext } from "@/lib/session";

/**
 * Sign-up used to email a verification link and show this page. Accounts now verify with a
 * 6-digit code; old bookmarks land on the code page.
 */
export default async function CheckEmailPage({
  searchParams,
}: PageProps<"/check-email">) {
  const params = await searchParams;
  const email = typeof params.email === "string" ? params.email : "";
  const next = safeNext(params.next, "/onboarding");
  redirect(
    email
      ? `/verify-email?${new URLSearchParams({ email, next })}`
      : "/sign-in",
  );
}
