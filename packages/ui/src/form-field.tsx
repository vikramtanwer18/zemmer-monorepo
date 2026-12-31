"use client";

import { Eye, EyeOff } from "lucide-react";
import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { useFieldError } from "./action-form";
import { cn } from "./cn";

const controlClass =
  "min-w-0 max-w-full w-full rounded-md border border-border bg-surface px-3 text-sm text-foreground placeholder:text-muted disabled:cursor-not-allowed disabled:opacity-60";

function useFieldIds(id: string | undefined, hint?: string, error?: string) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = [error ? errorId : null, hint ? hintId : null]
    .filter(Boolean)
    .join(" ");
  return { inputId, hintId, errorId, describedBy: describedBy || undefined };
}

function FieldShell({
  label,
  inputId,
  hint,
  hintId,
  error,
  errorId,
  actionError,
  required,
  children,
}: {
  label: string;
  inputId: string;
  hint?: ReactNode;
  hintId: string;
  error?: string;
  errorId: string;
  actionError: boolean;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div data-field="" className="flex min-w-0 flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="break-words text-sm font-medium text-foreground"
      >
        {label}
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-danger">
            *
          </span>
        )}
      </label>
      <div className="flex min-w-0 flex-col gap-1.5">
        {children}
        {hint && !error && (
          <p id={hintId} className="text-xs text-muted">
            {hint}
          </p>
        )}
        {error && (
          <p
            id={errorId}
            data-action-error={actionError || undefined}
            role="alert"
            className="text-xs text-danger"
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

export type FormFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  /** Overrides the error from the surrounding ActionForm. */
  error?: string;
};

/** Label + input + hint or error, linked through ids so screen readers read the error. */
export function FormField({
  label,
  hint,
  error,
  id,
  className,
  name,
  required,
  ...props
}: FormFieldProps) {
  const formError = useFieldError(name);
  const shown = error ?? formError;
  const ids = useFieldIds(id, hint, shown);
  const isPassword = props.type === "password";
  const [revealed, setRevealed] = useState(false);
  const input = (
    <input
      id={ids.inputId}
      name={name}
      required={required}
      aria-invalid={shown ? true : undefined}
      aria-describedby={ids.describedBy}
      className={cn(
        controlClass,
        "h-10",
        // Room for the eye button; Edge's own reveal button would make a second eye.
        isPassword && "pr-10 [&::-ms-reveal]:hidden",
        shown && "border-danger",
        className,
      )}
      {...props}
      type={isPassword && revealed ? "text" : props.type}
    />
  );
  return (
    <FieldShell
      label={label}
      hint={hint}
      error={shown}
      actionError={!!formError && !error}
      required={required}
      {...ids}
    >
      {isPassword ? (
        <div className="relative">
          {input}
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            disabled={props.disabled}
            aria-controls={ids.inputId}
            aria-pressed={revealed}
            title={revealed ? "Hide" : "Show"}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {/* Text, not aria-label: screen readers hear "Show password", and looking the field up by
                its label ("Password") still finds only the input. */}
            <span className="sr-only">
              {revealed ? "Hide" : "Show"} {label.toLowerCase()}
            </span>
            {revealed ? (
              <EyeOff className="size-4" aria-hidden />
            ) : (
              <Eye className="size-4" aria-hidden />
            )}
          </button>
        </div>
      ) : (
        input
      )}
    </FieldShell>
  );
}

export type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  hint?: string;
  error?: string;
  options: { value: string; label: string }[];
  /** Adds an empty first option with this text. */
  placeholder?: string;
};

export function SelectField({
  label,
  hint,
  error,
  id,
  className,
  name,
  options,
  placeholder,
  required,
  ...props
}: SelectFieldProps) {
  const formError = useFieldError(name);
  const shown = error ?? formError;
  const ids = useFieldIds(id, hint, shown);
  return (
    <FieldShell
      label={label}
      hint={hint}
      error={shown}
      actionError={!!formError && !error}
      required={required}
      {...ids}
    >
      <select
        id={ids.inputId}
        name={name}
        required={required}
        aria-invalid={shown ? true : undefined}
        aria-describedby={ids.describedBy}
        className={cn(
          controlClass,
          "h-10",
          shown && "border-danger",
          className,
        )}
        {...props}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

export type TextareaFieldProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  hint?: string;
  error?: string;
};

export function TextareaField({
  label,
  hint,
  error,
  id,
  className,
  name,
  required,
  ...props
}: TextareaFieldProps) {
  const formError = useFieldError(name);
  const shown = error ?? formError;
  const ids = useFieldIds(id, hint, shown);
  return (
    <FieldShell
      label={label}
      hint={hint}
      error={shown}
      actionError={!!formError && !error}
      required={required}
      {...ids}
    >
      <textarea
        id={ids.inputId}
        name={name}
        required={required}
        aria-invalid={shown ? true : undefined}
        aria-describedby={ids.describedBy}
        className={cn(
          controlClass,
          "min-h-20 py-2",
          shown && "border-danger",
          className,
        )}
        {...props}
      />
    </FieldShell>
  );
}

export type CheckboxFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type"
> & {
  label: string;
  hint?: string;
};

export function CheckboxField({
  label,
  hint,
  id,
  className,
  name,
  ...props
}: CheckboxFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const formError = useFieldError(name);
  return (
    <div className={cn("flex min-w-0 items-start gap-2", className)}>
      <input
        id={inputId}
        name={name}
        type="checkbox"
        aria-describedby={hint ? `${inputId}-hint` : undefined}
        className="mt-0.5 size-4 shrink-0 rounded border-border accent-primary"
        {...props}
      />
      <div className="flex flex-col gap-0.5">
        <label
          htmlFor={inputId}
          className="text-sm font-medium text-foreground"
        >
          {label}
        </label>
        {hint && (
          <p id={`${inputId}-hint`} className="text-xs text-muted">
            {hint}
          </p>
        )}
        {formError && (
          <p role="alert" className="text-xs text-danger">
            {formError}
          </p>
        )}
      </div>
    </div>
  );
}
