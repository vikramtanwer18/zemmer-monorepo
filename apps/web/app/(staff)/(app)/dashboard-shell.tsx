"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppShell, LinkContext, type AppShellProps } from "@gym/ui";

export function DashboardShell(props: AppShellProps) {
  const pathname = usePathname();
  return (
    <LinkContext.Provider value={Link}>
      <AppShell {...props} currentPath={pathname ?? props.currentPath} />
    </LinkContext.Provider>
  );
}
