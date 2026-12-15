import { ZemmerLogo } from "@gym/ui";
import { Check } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Sign-in, sign-up and onboarding pages, in the Zemmer website's look: a concrete panel (the
 * website's page colour) on one side with the message for this step, the form on white on the
 * other side (no floating card). The panel uses type and drawn bumper plates only: the website's design rules
 * allow no stock photos, AI images of people or illustrations.
 */

export const OWNER_STEPS = [
  "Create your account",
  "Verify your email",
  "Set up your gym",
] as const;

export type AuthAside = {
  heading: string;
  body?: string;
  /**
   * Short, true statements about the product (no made-up data), each marked with its module's
   * plate colour as on the website: blue members, red billing, yellow WhatsApp, green check-in.
   */
  points?: { text: string; plate: keyof typeof PLATE_FILLS }[];
  /** Owner sign-up progress: 1, 2 or 3 of OWNER_STEPS. */
  step?: 1 | 2 | 3;
};

const DEFAULT_ASIDE: AuthAside = {
  heading: "Your front desk, ready when you are.",
  body: "Members, renewals, dues and check-ins for every branch, in one place.",
};

export function AuthSplit({
  brand,
  title,
  description,
  aside = DEFAULT_ASIDE,
  footer,
  children,
}: {
  /** Accessible name of the logo (the platform name). */
  brand: string;
  title: string;
  description?: ReactNode;
  aside?: AuthAside;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-surface lg:grid lg:grid-cols-12">
      {/* Concrete: the website's page colour. The form sits on white beside it. */}
      <aside className="relative hidden overflow-hidden border-r border-steel bg-concrete text-foreground lg:col-span-5 lg:flex lg:flex-col lg:justify-between lg:gap-12 lg:p-12 xl:p-16">
        <a href="/" className="self-start rounded-sm">
          <ZemmerLogo title={brand} className="h-8 w-auto" />
        </a>

        <div className="max-w-md">
          <p className="font-display text-5xl leading-[0.95] font-extrabold tracking-[-0.01em] xl:text-6xl">
            {aside.heading}
          </p>
          {aside.body && (
            <p className="mt-5 text-lg leading-relaxed text-muted">
              {aside.body}
            </p>
          )}
          {aside.points && (
            <ul className="mt-8 flex flex-col gap-3">
              {aside.points.map((point) => (
                <li key={point.text} className="flex items-start gap-3">
                  {/* A thin dark ring keeps plate yellow visible on concrete. */}
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 size-3 shrink-0 rounded-full ring-1 ring-foreground/25 ring-inset ${PLATE_FILLS[point.plate]}`}
                  />
                  <span className="text-foreground">{point.text}</span>
                </li>
              ))}
            </ul>
          )}
          {aside.step && <Steps current={aside.step} />}
        </div>

        <Plates />
      </aside>

      <div className="flex min-h-dvh flex-col lg:col-span-7">
        <header className="px-4 pt-6 sm:px-8 lg:hidden">
          <a href="/" className="inline-block rounded-sm">
            <ZemmerLogo title={brand} className="h-7 w-auto" />
          </a>
        </header>
        <main
          id="main"
          className="flex flex-1 items-start justify-center px-4 py-10 sm:px-8 lg:items-center lg:py-16"
        >
          <div className="w-full max-w-md">
            {aside.step && (
              <p className="mb-3 text-sm text-muted lg:hidden">
                Step {aside.step} of {OWNER_STEPS.length}:{" "}
                {OWNER_STEPS[aside.step - 1]}
              </p>
            )}
            <h1 className="font-display text-4xl leading-none font-extrabold tracking-[-0.01em] text-foreground sm:text-5xl">
              {title}
            </h1>
            {description && (
              <p className="mt-3 text-base leading-relaxed text-muted">
                {description}
              </p>
            )}
            <div className="mt-8">{children}</div>
            {footer && (
              <div className="mt-8 border-t border-border pt-6 text-sm text-muted">
                {footer}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

const PLATE_FILLS = {
  blue: "bg-primary",
  red: "bg-plate-red",
  yellow: "bg-plate-yellow",
  green: "bg-plate-green",
} as const;

function Steps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol aria-label="Sign-up steps" className="mt-10 flex flex-col gap-4">
      {OWNER_STEPS.map((label, i) => {
        const n = i + 1;
        const done = n < current;
        const active = n === current;
        return (
          <li
            key={label}
            aria-current={active ? "step" : undefined}
            className="flex items-center gap-4"
          >
            <span
              className={
                done
                  ? "flex size-8 items-center justify-center rounded-full bg-plate-green text-white"
                  : active
                    ? "flex size-8 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground"
                    : "flex size-8 items-center justify-center rounded-full border border-steel bg-surface text-muted"
              }
            >
              {done ? (
                <Check
                  aria-hidden="true"
                  className="size-4"
                  strokeWidth={2.5}
                />
              ) : (
                n
              )}
            </span>
            <span
              className={
                active ? "font-semibold text-foreground" : "text-muted"
              }
            >
              {label}
              {done && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Bumper plates in the colour code painted on real Olympic plates (green 10 kg, yellow 15 kg,
 * blue 20 kg, red 25 kg), the same code the website uses. Decorative.
 */
function Plates() {
  const plates = [
    { kg: 10, r: 34, fill: "var(--color-plate-green)", text: "#ffffff" },
    { kg: 15, r: 42, fill: "var(--color-plate-yellow)", text: "#14181f" },
    { kg: 20, r: 50, fill: "var(--color-primary)", text: "#ffffff" },
    { kg: 25, r: 58, fill: "var(--color-plate-red)", text: "#ffffff" },
  ];
  let x = 0;
  const placed = plates.map((p) => {
    const cx = x + p.r;
    x += p.r * 2 + 14;
    return { ...p, cx };
  });
  const width = x - 14;
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} 120`}
      className="w-full max-w-sm"
    >
      {placed.map((p) => (
        <g key={p.kg}>
          {/* The outline keeps plate yellow visible on concrete. */}
          <circle
            cx={p.cx}
            cy={60}
            r={p.r - 1}
            fill={p.fill}
            stroke="rgba(20,24,31,0.25)"
            strokeWidth={2}
          />
          <circle
            cx={p.cx}
            cy={60}
            r={p.r - 7}
            fill="none"
            stroke="rgba(0,0,0,0.18)"
            strokeWidth={2}
          />
          <circle cx={p.cx} cy={60} r={9} fill="#16181d" />
          <circle cx={p.cx} cy={60} r={4.5} fill="#c9ced6" />
          <text
            x={p.cx}
            y={60 - p.r / 2 + 2}
            textAnchor="middle"
            dominantBaseline="middle"
            fill={p.text}
            // A CSS variable doesn't resolve in an SVG attribute; it does in style. (--font-display
            // is inlined by Tailwind, so use the font's own variable.)
            style={{
              fontFamily:
                "var(--font-big-shoulders), 'Arial Narrow', sans-serif",
            }}
            fontWeight={800}
            fontSize={p.r * 0.42}
          >
            {p.kg}
          </text>
        </g>
      ))}
    </svg>
  );
}
