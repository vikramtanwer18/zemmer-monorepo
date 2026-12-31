"use client";

import { RouterLink } from "./router-link";
import { LoaderCircle } from "lucide-react";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";
import { cn } from "./cn";

const variants = {
  primary: "bg-primary text-primary-foreground hover:bg-primary/90",
  secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/90",
  accent: "bg-accent text-accent-foreground hover:bg-accent/90",
  outline:
    "border border-border bg-surface text-foreground hover:bg-background",
  ghost: "bg-transparent text-foreground hover:bg-foreground/5",
  danger: "bg-danger text-white hover:bg-danger/90",
} as const;

const sizes = {
  sm: "h-8 px-3 text-sm gap-1.5",
  md: "h-10 px-4 text-sm gap-2",
  lg: "h-12 px-6 text-base gap-2",
} as const;

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  /** Shows a spinner, disables the button and sets aria-busy. */
  loading?: boolean;
};

/**
 * A submit button shows the spinner by itself while its form's action runs (any `<form action>`,
 * not only ActionForm), and every submit button of that form is disabled so it can't be sent
 * twice. With several submit buttons told apart by name/value, only the one pressed spins.
 */
function useSubmitting(
  type: ButtonProps["type"],
  name: string | undefined,
  value: ButtonProps["value"],
) {
  const status = useFormStatus();
  if (type !== "submit" || !status.pending)
    return { busy: false, locked: false };
  if (name && status.data) {
    const sent = status.data.get(name);
    return { busy: sent === String(value ?? ""), locked: true };
  }
  return { busy: true, locked: true };
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  const submitting = useSubmitting(type, props.name, props.value);
  const busy = loading || submitting.busy;
  return (
    <button
      type={type}
      disabled={disabled || busy || submitting.locked}
      aria-busy={busy || undefined}
      className={cn(
        "inline-flex max-w-full cursor-pointer items-center justify-center rounded-md text-center leading-5 font-medium transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-60",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {busy && (
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
      )}
      {children}
    </button>
  );
}

/** The button look for a link (navigation should be a link, not a button). */
export function LinkButton({
  variant = "primary",
  size = "md",
  className,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
}) {
  return (
    <RouterLink
      className={cn(
        "inline-flex max-w-full items-center justify-center rounded-md text-center leading-5 font-medium transition-colors",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}
