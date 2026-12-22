"use client";

import { Button, useFieldError } from "@gym/ui";
import { ArrowDown, SendHorizontal } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";

/** How close to the bottom (px) still counts as "reading the latest". */
const NEAR_BOTTOM = 96;

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The message list in its own scroll area, opened at the newest message. When messages are
 * added it follows them if you were already at the bottom (or just sent one); if you had
 * scrolled up to read history it stays put and offers a "New messages" button instead.
 */
export function ChatScroller({
  count,
  lastId,
  lastIsOutgoing,
  children,
}: {
  count: number;
  lastId: string | null;
  lastIsOutgoing: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const seenLast = useRef<string | null>(null);
  const [unseen, setUnseen] = useState(false);

  const toBottom = useCallback((smooth: boolean) => {
    const el = ref.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth && !reducedMotion() ? "smooth" : "auto",
    });
    atBottom.current = true;
    setUnseen(false);
  }, []);

  // Before paint, so the first view is already at the newest message (no jump).
  useLayoutEffect(() => {
    if (seenLast.current === null) {
      toBottom(false);
    } else if (lastId !== seenLast.current) {
      if (atBottom.current || lastIsOutgoing) toBottom(true);
      else setUnseen(true);
    }
    seenLast.current = lastId;
  }, [count, lastId, lastIsOutgoing, toBottom]);

  // Keep following when content grows without a new message (e.g. a status line appears).
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    for (const child of Array.from(el.children)) ro.observe(child);
    return () => ro.disconnect();
  }, [count]);

  return (
    <div className="relative">
      <div
        ref={ref}
        role="log"
        aria-label="Messages"
        aria-live="polite"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
          if (atBottom.current) setUnseen(false);
        }}
        className="h-[55dvh] min-h-64 overflow-y-auto overscroll-contain rounded-md bg-background/60 px-2 py-3 focus-visible:outline-2 focus-visible:outline-primary sm:px-3 lg:h-[60dvh]"
      >
        {children}
      </div>
      {unseen && (
        <button
          type="button"
          onClick={() => toBottom(true)}
          className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-md"
        >
          <ArrowDown aria-hidden="true" className="size-3.5" />
          New messages
        </button>
      )}
    </div>
  );
}

function SendButton({ empty }: { empty: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      loading={pending}
      disabled={empty}
      aria-label="Send"
      className="h-11 min-w-11 shrink-0 px-3 sm:px-4"
    >
      {!pending && <SendHorizontal aria-hidden="true" className="size-4" />}
      <span className="hidden sm:inline">Send</span>
    </Button>
  );
}

/** Textarea that grows with its text, Send on its right. Must sit inside an ActionForm. */
export function ReplyComposer({ hint }: { hint: string }) {
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const error = useFieldError("body");
  const [empty, setEmpty] = useState(true);

  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    setEmpty(!el.value.trim());
  }, []);

  // ActionForm resets the form after a send; shrink back to one line then.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onReset = () => requestAnimationFrame(resize);
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [resize]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends, Shift+Enter adds a line. Phones/tablets keep Enter as a new line.
    if (
      e.key !== "Enter" ||
      e.shiftKey ||
      e.nativeEvent.isComposing ||
      window.matchMedia("(pointer: coarse)").matches
    )
      return;
    e.preventDefault();
    if (e.currentTarget.value.trim()) e.currentTarget.form?.requestSubmit();
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-end gap-2">
        <label htmlFor={id} className="sr-only">
          Reply
        </label>
        <textarea
          ref={ref}
          id={id}
          name="body"
          rows={1}
          required
          maxLength={4096}
          placeholder="Type a reply…"
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
          onInput={resize}
          onKeyDown={onKeyDown}
          className={`max-h-40 min-h-11 w-full flex-1 resize-none rounded-md border bg-surface px-3 py-2.5 text-sm leading-5 text-foreground placeholder:text-muted ${error ? "border-danger" : "border-border"}`}
        />
        <SendButton empty={empty} />
      </div>
      <p
        id={`${id}-hint`}
        className={`text-xs ${error ? "text-danger" : "text-muted"}`}
      >
        {error ?? (
          <>
            {/* Phones keep Enter as a new line, so the shortcut hint is for mouse/trackpad only. */}
            <span className="hidden pointer-fine:inline">
              Enter to send, Shift+Enter for a new line.{" "}
            </span>
            {hint}
          </>
        )}
      </p>
    </div>
  );
}
