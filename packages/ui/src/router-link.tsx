"use client";

import {
  createContext,
  useContext,
  type ComponentPropsWithRef,
  type ComponentType,
} from "react";

type AnchorProps = ComponentPropsWithRef<"a">;

// Apps provide their router. Standalone UI and document links keep browser navigation.
export const LinkContext = createContext<ComponentType<
  AnchorProps & { href: string }
> | null>(null);

export function RouterLink(props: AnchorProps) {
  const Link = useContext(LinkContext);
  const { href, target, download } = props;
  if (
    !Link ||
    !href ||
    target ||
    download != null ||
    !/^\/(?!\/|api\/)|^\?/.test(href) ||
    /\/export(?:[?#]|$)/.test(href)
  ) {
    return <a {...props} />;
  }
  return <Link {...props} href={href} />;
}
