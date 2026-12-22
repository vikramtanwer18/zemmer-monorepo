"use client";

import Link from "next/link";
import type { AutomationEditorOptions } from "@gym/core/automation";
import {
  conditionFieldsFor,
  EXIT_LABELS,
  exitsFor,
  isScanTrigger,
  RETENTION_KIND_LABELS,
  STEP_LABELS,
  stepTypesFor,
  subjectOf,
  TRIGGER_LABELS,
  workflowDefinitionSchema,
  type Condition,
  type ConditionField,
  type ExitWhen,
  type RetentionKindFilter,
  type ScanTrigger,
  type Step,
  type StepType,
  type TriggerType,
  type WorkflowDefinition,
} from "@gym/core/automation/definition";
import {
  suggestVariableMap,
  VARIABLE_SOURCES,
  type VariableMap,
  type VariableSource,
} from "@gym/core/messaging/variables";
import {
  ActionForm,
  Alert,
  Button,
  Card,
  cn,
  FormField,
  IconButton,
  SelectField,
  SubmitButton,
  TextareaField,
} from "@gym/ui";
import {
  ArrowDown,
  ArrowUp,
  Bell,
  CircleStop,
  Clock,
  Flag,
  Funnel,
  ListTodo,
  Megaphone,
  MessageCircle,
  ShieldCheck,
  Trash2,
  UserPlus,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useId, useMemo, useState, useTransition, type ReactNode } from "react";
import {
  previewWorkflowAction,
  saveWorkflowAction,
  type PreviewResult,
} from "./actions";
import {
  conditionText,
  exitText,
  stepText,
  triggerText,
} from "./workflow-summary";

type Options = AutomationEditorOptions;
type Template = Options["templates"][number];
type StepDraft = Step & { key: string };
type Draft = {
  trigger: WorkflowDefinition["trigger"];
  conditions: Condition[];
  steps: StepDraft[];
  exitWhen: ExitWhen[];
};
/** Where a problem is shown: "trigger", "conditions.0", "steps.2", "steps". */
type Problems = Map<string, string[]>;

const MAX_STEPS = 12;

const TRIGGER_GROUPS: { label: string; triggers: TriggerType[] }[] = [
  {
    label: "Leads and trials",
    triggers: [
      "lead.created",
      "lead.uncontacted_sla_breached",
      "trial.booked",
      "trial.attended",
      "trial.no_show",
      "lead.converted",
    ],
  },
  {
    label: "Members",
    triggers: [
      "membership.activated",
      "class.booking_cancelled",
      "retention.flagged",
      "referral.converted",
    ],
  },
  {
    label: "Checked every morning",
    triggers: ["membership.expiring", "membership.expired", "payment.overdue"],
  },
];

const DAYS: Record<
  ScanTrigger,
  { label: string; hint: string; initial: number }
> = {
  "membership.expiring": {
    label: "How many days before the end date?",
    hint: "7 = a week before the last day. 0 = on the last day.",
    initial: 7,
  },
  "membership.expired": {
    label: "How many days after it ended?",
    hint: "0 = the day after the last day.",
    initial: 3,
  },
  "payment.overdue": {
    label: "How many days after the due date?",
    hint: "0 = on the due date itself.",
    initial: 3,
  },
};

const STEP_ICONS: Record<StepType, LucideIcon> = {
  send_template: MessageCircle,
  wait: Clock,
  create_task: ListTodo,
  notify: Bell,
  owner_alert: Megaphone,
  assign_staff: UserPlus,
  update_lead_stage: Flag,
  approval: ShieldCheck,
};

const STEP_HELP: Record<StepType, string> = {
  send_template: "An approved WhatsApp message",
  wait: "Pause before the next step",
  create_task: "A to-do for your staff",
  notify: "In-app notification for staff",
  owner_alert: "App and email to the owners",
  assign_staff: "Give the lead to someone",
  update_lead_stage: "Move the lead on the board",
  approval: "Wait for a yes before going on",
};

/** Order of the "Add a step" buttons. */
const STEP_ORDER: StepType[] = [
  "send_template",
  "wait",
  "create_task",
  "notify",
  "owner_alert",
  "assign_staff",
  "update_lead_stage",
  "approval",
];

const CONDITION_LABELS: Record<ConditionField, string> = {
  branch: "Branch",
  plan: "Plan",
  amountMinor: "Amount",
  leadSource: "Lead source",
  segment: "Audience",
};

let seq = 0;
const newKey = () => `step-${++seq}`;

function newStep(type: StepType, lead: boolean): StepDraft {
  const key = newKey();
  switch (type) {
    case "wait":
      return { key, type, hours: 24 };
    case "send_template":
      return { key, type, templateId: "", variables: {} };
    case "create_task":
      return {
        key,
        type,
        title: "",
        dueInHours: 24,
        assignTo: lead ? "LEAD_OWNER" : "UNASSIGNED",
      };
    case "assign_staff":
      return { key, type, mode: "ROUND_ROBIN" };
    case "notify":
      return { key, type, to: "OWNERS", message: "" };
    case "owner_alert":
      return { key, type, message: "" };
    case "update_lead_stage":
      return { key, type, stageId: "" };
    case "approval":
      return { key, type, note: "" };
  }
}

/**
 * Starting state. A template from an earlier WhatsApp connection is swapped for the template
 * with the same name on the connected number (a reconnect gives templates new ids).
 */
function initialDraft(
  definition: WorkflowDefinition | null,
  o: Options,
): { draft: Draft; notices: string[] } {
  if (!definition)
    return {
      draft: {
        trigger: { type: "membership.activated" },
        conditions: [],
        steps: [],
        exitWhen: [],
      },
      notices: [],
    };
  const notices: string[] = [];
  const steps = definition.steps.map((s, i): StepDraft => {
    if (
      s.type === "send_template" &&
      !o.templates.some((t) => t.id === s.templateId)
    ) {
      const before = o.previousTemplates.find((t) => t.id === s.templateId);
      const same = before
        ? (o.templates.find(
            (t) => t.name === before.name && t.language === before.language,
          ) ?? o.templates.find((t) => t.name === before.name))
        : undefined;
      if (same) {
        notices.push(
          `Step ${i + 1} now uses “${same.name}” on your connected WhatsApp number (the old copy belonged to an earlier connection). Save to keep it.`,
        );
        return { ...s, key: newKey(), templateId: same.id };
      }
    }
    return { ...s, key: newKey() };
  });
  return {
    draft: {
      trigger: definition.trigger,
      conditions: definition.conditions,
      steps,
      exitWhen: definition.exitWhen,
    },
    notices,
  };
}

function serialize(d: Draft) {
  const t = d.trigger;
  return {
    trigger: {
      type: t.type,
      ...(isScanTrigger(t.type) ? { days: t.days } : {}),
      ...(t.type === "retention.flagged" && t.retentionKinds?.length
        ? { retentionKinds: t.retentionKinds }
        : {}),
    },
    conditions: d.conditions,
    steps: d.steps.map(({ key: _key, ...s }) => s),
    exitWhen: d.exitWhen,
  };
}

const add = (p: Problems, at: string, message: string) =>
  p.set(at, [...(p.get(at) ?? []), message]);

/** Everything that would stop a save, in words, next to the part it is about. */
function checkDraft(d: Draft, o: Options): Problems {
  const p: Problems = new Map();
  const lead = subjectOf(d.trigger.type) === "LEAD";
  if (isScanTrigger(d.trigger.type)) {
    const days = d.trigger.days;
    if (days === undefined || !Number.isInteger(days) || days < 0 || days > 365)
      add(p, "trigger", "Enter a number of days from 0 to 365.");
  }
  d.conditions.forEach((c, i) => {
    const at = `conditions.${i}`;
    if (c.field === "segment") {
      if (!c.value) add(p, at, "Pick an audience.");
    } else if (c.field === "amountMinor") {
      if (!Number.isFinite(c.value) || c.value < 0)
        add(p, at, "Enter an amount in rupees.");
    } else if (!c.value.length) add(p, at, "Tick at least one.");
  });
  if (!d.steps.length) add(p, "steps", "Add at least one step.");
  else if (d.steps[d.steps.length - 1]!.type === "wait")
    add(
      p,
      "steps",
      "A workflow can't end with a wait. Add a step after it, or remove the wait.",
    );
  d.steps.forEach((s, i) => {
    const at = `steps.${i}`;
    if (!stepTypesFor(d.trigger.type).includes(s.type))
      add(p, at, "This step only works when the trigger is about a lead.");
    switch (s.type) {
      case "wait":
        if (!Number.isInteger(s.hours) || s.hours < 1 || s.hours > 24 * 60)
          add(p, at, "Wait between 1 hour and 60 days.");
        break;
      case "send_template": {
        const t = o.templates.find((x) => x.id === s.templateId);
        if (!t) {
          add(p, at, "Pick a WhatsApp template.");
          break;
        }
        const missing = t.variables.filter((v) => {
          const b = s.variables[v];
          return !b || ("text" in b && !b.text.trim());
        });
        if (missing.length)
          add(
            p,
            at,
            `Say what goes in ${missing.map((m) => `{{${m}}}`).join(", ")}.`,
          );
        break;
      }
      case "create_task":
        if (!s.title.trim()) add(p, at, "Enter the task title.");
        if (s.assignTo === "USER" && !s.userId)
          add(p, at, "Pick the staff member.");
        if (s.assignTo === "LEAD_OWNER" && !lead)
          add(p, at, "Members have no lead owner: pick who gets the task.");
        if (
          !Number.isInteger(s.dueInHours) ||
          s.dueInHours < 0 ||
          s.dueInHours > 24 * 30
        )
          add(p, at, "Due within 30 days.");
        break;
      case "assign_staff":
        if (s.mode === "USER" && !s.userId)
          add(p, at, "Pick the staff member.");
        break;
      case "notify":
        if (!s.message.trim()) add(p, at, "Enter the message.");
        if (s.to === "LEAD_OWNER" && !lead)
          add(p, at, "Members have no lead owner: pick who to notify.");
        break;
      case "owner_alert":
        if (!s.message.trim()) add(p, at, "Enter the message.");
        break;
      case "update_lead_stage":
        if (!o.stages.some((x) => x.id === s.stageId))
          add(p, at, "Pick a stage.");
        break;
      case "approval":
        if (!s.note.trim()) add(p, at, "Say what the approver should check.");
        break;
    }
  });
  // Last line of defence: the same schema the server uses.
  if (!p.size) {
    const parsed = workflowDefinitionSchema.safeParse(serialize(d));
    if (!parsed.success)
      for (const issue of parsed.error.issues) {
        const [part, index] = issue.path;
        add(
          p,
          part === "steps" && typeof index === "number"
            ? `steps.${index}`
            : part === "conditions" && typeof index === "number"
              ? `conditions.${index}`
              : part === "trigger"
                ? "trigger"
                : "steps",
          issue.message,
        );
      }
  }
  return p;
}

function whereLabel(at: string): string {
  if (at === "trigger") return "When";
  if (at === "steps") return "Steps";
  const [part, i] = at.split(".");
  return part === "steps"
    ? `Step ${Number(i) + 1}`
    : `Condition ${Number(i) + 1}`;
}

// --- small building blocks ----------------------------------------------------------------------

function Section({
  n,
  icon: Icon,
  title,
  hint,
  children,
  testId,
}: {
  n: number;
  icon: LucideIcon;
  title: string;
  hint?: string;
  children: ReactNode;
  testId?: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-testid={testId}>
      <Card className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"
          >
            <Icon className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col">
            <h2 id={id} className="text-base font-semibold">
              <span className="sr-only">Part {n}: </span>
              {title}
            </h2>
            {hint && <p className="text-sm text-muted">{hint}</p>}
          </div>
        </div>
        {children}
      </Card>
    </section>
  );
}

function Problem({ messages }: { messages?: string[] }) {
  if (!messages?.length) return null;
  return (
    <p role="alert" className="text-sm text-danger">
      {messages.join(" ")}
    </p>
  );
}

function NumberWithUnit({
  label,
  hours,
  onChange,
  min,
  max,
  hint,
  error,
}: {
  label: string;
  hours: number;
  onChange: (hours: number) => void;
  min: number;
  max: number;
  hint?: string;
  error?: string;
}) {
  const id = useId();
  const [unit, setUnit] = useState<"hours" | "days">(
    hours > 0 && hours % 24 === 0 ? "days" : "hours",
  );
  const factor = unit === "days" ? 24 : 1;
  const shown = Number.isFinite(hours) ? hours / factor : "";
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={Math.ceil(min / factor)}
          max={Math.floor(max / factor)}
          value={shown}
          aria-invalid={error ? true : undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(e) =>
            onChange(
              e.target.value === ""
                ? Number.NaN
                : Math.round(Number(e.target.value) * factor),
            )
          }
          className={cn(
            "h-10 w-24 rounded-md border border-border bg-surface px-3 text-sm",
            error && "border-danger",
          )}
        />
        <select
          aria-label={`${label}: unit`}
          value={unit}
          onChange={(e) => {
            const next = e.target.value as "hours" | "days";
            setUnit(next);
            // Keep the number the person typed, in the new unit.
            if (Number.isFinite(hours))
              onChange(
                next === "days" ? (hours / factor) * 24 : hours / factor,
              );
          }}
          className="h-10 rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="hours">hours</option>
          <option value="days">days</option>
        </select>
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A text field with "Insert a detail…" that adds {{first_name}} and friends at the end. */
function TextWithDetails({
  label,
  value,
  onChange,
  maxLength,
  multiline,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  maxLength: number;
  multiline?: boolean;
  hint?: string;
}) {
  const insert = (source: string) => {
    if (!source) return;
    const token = `{{${source}}}`;
    const next =
      value && !value.endsWith(" ") ? `${value} ${token}` : `${value}${token}`;
    onChange(next.slice(0, maxLength));
  };
  return (
    <div className="flex flex-col gap-2">
      {multiline ? (
        <TextareaField
          label={label}
          value={value}
          maxLength={maxLength}
          rows={2}
          hint={hint}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <FormField
          label={label}
          value={value}
          maxLength={maxLength}
          hint={hint}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <select
        aria-label={`${label}: insert a detail`}
        value=""
        onChange={(e) => insert(e.target.value)}
        className="h-9 w-fit max-w-full rounded-md border border-border bg-surface px-2 text-xs"
      >
        <option value="">+ Insert a detail…</option>
        {Object.entries(VARIABLE_SOURCES).map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

function PickList({
  legend,
  items,
  value,
  onChange,
  empty,
}: {
  legend: string;
  items: { id: string; name: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
  empty: string;
}) {
  // Picks that no longer exist (archived plan, closed branch) stay visible so they can be unticked.
  const all = [
    ...items,
    ...value
      .filter((id) => !items.some((i) => i.id === id))
      .map((id) => ({ id, name: "(no longer available)" })),
  ];
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="sr-only">{legend}</legend>
      {all.length === 0 && <p className="text-sm text-muted">{empty}</p>}
      <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
        {all.map((item) => (
          <label
            key={item.id}
            className="flex min-h-9 items-center gap-2 rounded-md px-1 text-sm hover:bg-foreground/5"
          >
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={value.includes(item.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value, item.id]
                    : value.filter((v) => v !== item.id),
                )
              }
            />
            {item.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// --- step editors -------------------------------------------------------------------------------

function TemplateStep({
  step,
  set,
  templates,
  previous,
}: {
  step: Extract<StepDraft, { type: "send_template" }>;
  set: (s: Extract<StepDraft, { type: "send_template" }>) => void;
  templates: Template[];
  previous: Options["previousTemplates"];
}) {
  const t = templates.find((x) => x.id === step.templateId);
  const gone =
    !t && step.templateId
      ? previous.find((x) => x.id === step.templateId)
      : undefined;
  if (!templates.length)
    return (
      <Alert tone="warning">
        No approved WhatsApp templates yet. Connect WhatsApp and sync your
        templates in{" "}
        <Link href="/settings/whatsapp" className="underline">
          Settings → WhatsApp
        </Link>
        , then come back.
      </Alert>
    );
  const bind = (v: string, value: string) => {
    const variables: VariableMap = { ...step.variables };
    if (value === "") delete variables[v];
    else if (value === "__text") variables[v] = { text: "" };
    else variables[v] = { source: value as VariableSource };
    set({ ...step, variables });
  };
  const preview = (body: string) =>
    body.split(/(\{\{\s*[a-z0-9_]+\s*\}\})/gi).map((part, i) => {
      const m = /^\{\{\s*([a-z0-9_]+)\s*\}\}$/i.exec(part);
      if (!m) return <span key={i}>{part}</span>;
      const b = step.variables[m[1]!];
      const text = !b
        ? part
        : "text" in b
          ? b.text || part
          : `[${VARIABLE_SOURCES[b.source]}]`;
      return (
        <mark
          key={i}
          className={cn(
            "rounded px-0.5",
            b
              ? "bg-primary/15 text-foreground"
              : "bg-warning-soft text-warning",
          )}
        >
          {text}
        </mark>
      );
    });
  return (
    <div className="flex flex-col gap-3">
      <SelectField
        label="Template"
        value={t ? t.id : ""}
        placeholder="Choose a template…"
        options={templates.map((x) => ({
          value: x.id,
          label: `${x.name} (${x.category.toLowerCase()}, ${x.language})`,
        }))}
        onChange={(e) => {
          const next = templates.find((x) => x.id === e.target.value);
          set({
            ...step,
            templateId: e.target.value,
            variables: next ? suggestVariableMap(next.variables) : {},
          });
        }}
      />
      {gone && (
        <p className="text-sm text-warning">
          “{gone.name}” isn&apos;t on your connected WhatsApp number any more.
          Pick the template to use now.
        </p>
      )}
      {t && (
        <>
          {t.bodyText && (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">
                Message preview
              </span>
              <p
                className="max-w-prose rounded-lg rounded-tl-sm border border-border bg-background px-3 py-2 text-sm break-words whitespace-pre-wrap"
                data-testid="template-preview"
              >
                {preview(t.bodyText)}
              </p>
            </div>
          )}
          {t.variables.map((v) => {
            const b = step.variables[v];
            const choice = !b ? "" : "text" in b ? "__text" : b.source;
            return (
              <div key={v} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <SelectField
                  label={`Fill {{${v}}} with`}
                  value={choice}
                  placeholder="Choose…"
                  options={[
                    ...Object.entries(VARIABLE_SOURCES).map(([k, l]) => ({
                      value: k,
                      label: l,
                    })),
                    { value: "__text", label: "Text I type" },
                  ]}
                  onChange={(e) => bind(v, e.target.value)}
                />
                {b && "text" in b && (
                  <FormField
                    label={`Text for {{${v}}}`}
                    value={b.text}
                    maxLength={200}
                    onChange={(e) =>
                      set({
                        ...step,
                        variables: {
                          ...step.variables,
                          [v]: { text: e.target.value },
                        },
                      })
                    }
                  />
                )}
              </div>
            );
          })}
          <p className="text-xs text-muted">
            {t.category === "MARKETING"
              ? "Marketing template: only goes to people who agreed to offers on WhatsApp."
              : "Only goes to people who allow WhatsApp messages."}{" "}
            Anyone who replied STOP is skipped.
          </p>
        </>
      )}
    </div>
  );
}

function StepFields({
  step,
  set,
  o,
  lead,
}: {
  step: StepDraft;
  set: (s: StepDraft) => void;
  o: Options;
  lead: boolean;
}) {
  const staffOptions = o.staff.map((s) => ({ value: s.userId, label: s.name }));
  switch (step.type) {
    case "wait":
      return (
        <NumberWithUnit
          label="Wait for"
          hours={step.hours}
          min={1}
          max={24 * 60}
          hint="The next step runs after this. Up to 60 days."
          onChange={(hours) => set({ ...step, hours })}
        />
      );
    case "send_template":
      return (
        <TemplateStep
          step={step}
          set={set}
          templates={o.templates}
          previous={o.previousTemplates}
        />
      );
    case "create_task":
      return (
        <div className="flex flex-col gap-3">
          <TextWithDetails
            label="Task title"
            value={step.title}
            maxLength={120}
            onChange={(title) => set({ ...step, title })}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <NumberWithUnit
              label="Due in"
              hours={step.dueInHours}
              min={0}
              max={24 * 30}
              onChange={(dueInHours) => set({ ...step, dueInHours })}
            />
            <SelectField
              label="Who does it"
              value={step.assignTo}
              options={[
                ...(lead
                  ? [{ value: "LEAD_OWNER", label: "The lead's owner" }]
                  : []),
                { value: "UNASSIGNED", label: "Anyone (not assigned)" },
                { value: "USER", label: "A specific person" },
              ]}
              onChange={(e) =>
                set({
                  ...step,
                  assignTo: e.target.value as typeof step.assignTo,
                })
              }
            />
          </div>
          {step.assignTo === "USER" && (
            <SelectField
              label="Staff member"
              value={step.userId ?? ""}
              placeholder="Choose…"
              options={staffOptions}
              onChange={(e) =>
                set({ ...step, userId: e.target.value || undefined })
              }
            />
          )}
        </div>
      );
    case "assign_staff":
      return (
        <div className="flex flex-col gap-3">
          <SelectField
            label="Give the lead to"
            value={step.mode}
            options={[
              { value: "ROUND_ROBIN", label: "The next staff member in turn" },
              { value: "USER", label: "A specific person" },
            ]}
            onChange={(e) =>
              set({ ...step, mode: e.target.value as typeof step.mode })
            }
          />
          {step.mode === "USER" && (
            <SelectField
              label="Staff member"
              value={step.userId ?? ""}
              placeholder="Choose…"
              options={staffOptions}
              onChange={(e) =>
                set({ ...step, userId: e.target.value || undefined })
              }
            />
          )}
        </div>
      );
    case "notify":
      return (
        <div className="flex flex-col gap-3">
          <SelectField
            label="Who to notify"
            value={step.to}
            options={[
              { value: "OWNERS", label: "The owners and admins" },
              { value: "BRANCH_MANAGERS", label: "The branch managers" },
              ...(lead
                ? [{ value: "LEAD_OWNER", label: "The lead's owner" }]
                : []),
            ]}
            onChange={(e) =>
              set({ ...step, to: e.target.value as typeof step.to })
            }
          />
          <TextWithDetails
            label="Message"
            value={step.message}
            maxLength={300}
            multiline
            onChange={(message) => set({ ...step, message })}
          />
        </div>
      );
    case "owner_alert":
      return (
        <TextWithDetails
          label="Message"
          value={step.message}
          maxLength={300}
          multiline
          hint="Goes to the owners and admins in the app and by email."
          onChange={(message) => set({ ...step, message })}
        />
      );
    case "update_lead_stage":
      return (
        <SelectField
          label="Move the lead to"
          value={
            o.stages.some((s) => s.id === step.stageId) ? step.stageId : ""
          }
          placeholder="Choose a stage…"
          options={o.stages.map((s) => ({ value: s.id, label: s.name }))}
          onChange={(e) => set({ ...step, stageId: e.target.value })}
        />
      );
    case "approval":
      return (
        <FormField
          label="What should the approver check?"
          value={step.note}
          maxLength={200}
          hint="The workflow pauses here until someone says yes on the Approvals tab."
          onChange={(e) => set({ ...step, note: e.target.value })}
        />
      );
  }
}

// --- conditions ---------------------------------------------------------------------------------

function ConditionFields({
  c,
  set,
  o,
  lead,
  trigger,
}: {
  c: Condition;
  set: (c: Condition) => void;
  o: Options;
  lead: boolean;
  trigger: TriggerType;
}) {
  switch (c.field) {
    case "branch":
      return (
        <PickList
          legend="Branches"
          items={o.branches}
          value={c.value}
          empty="No branches."
          onChange={(value) => set({ ...c, value })}
        />
      );
    case "plan":
      return (
        <PickList
          legend="Plans"
          items={o.plans}
          value={c.value}
          empty="No plans yet. Add one under Plans."
          onChange={(value) => set({ ...c, value })}
        />
      );
    case "leadSource":
      return (
        <PickList
          legend="Lead sources"
          items={o.leadSources}
          value={c.value}
          empty="No lead sources yet."
          onChange={(value) => set({ ...c, value })}
        />
      );
    case "amountMinor":
      return (
        <div className="flex flex-wrap items-end gap-2">
          <SelectField
            label={trigger === "payment.overdue" ? "Amount due" : "Price"}
            value={c.op}
            options={[
              { value: "gte", label: "is at least" },
              { value: "lte", label: "is at most" },
            ]}
            onChange={(e) => set({ ...c, op: e.target.value as "gte" | "lte" })}
          />
          <FormField
            label="Rupees"
            type="number"
            inputMode="decimal"
            min={0}
            step="1"
            className="w-36"
            value={Number.isFinite(c.value) ? c.value / 100 : ""}
            onChange={(e) =>
              set({
                ...c,
                value:
                  e.target.value === ""
                    ? Number.NaN
                    : Math.round(Number(e.target.value) * 100),
              })
            }
          />
        </div>
      );
    case "segment": {
      const segments = o.segments.filter(
        (s) => s.entity === (lead ? "LEAD" : "MEMBER"),
      );
      return (
        <SelectField
          label="Audience"
          value={c.value}
          placeholder="Choose an audience…"
          hint="Saved under Campaigns → Audiences. Checked when the workflow starts."
          options={segments.map((s) => ({ value: s.id, label: s.name }))}
          onChange={(e) => set({ ...c, value: e.target.value })}
        />
      );
    }
  }
}

function newCondition(choice: string): Condition | null {
  switch (choice) {
    case "branch":
    case "plan":
    case "leadSource":
      return { field: choice, op: "in", value: [] };
    case "amount_gte":
      return { field: "amountMinor", op: "gte", value: Number.NaN };
    case "amount_lte":
      return { field: "amountMinor", op: "lte", value: Number.NaN };
    case "segment":
      return { field: "segment", op: "in", value: "" };
    default:
      return null;
  }
}

// --- the builder --------------------------------------------------------------------------------

/**
 * The visual workflow builder: when → only if → then do this → stop early when. Staff pick
 * everything by name; the result is checked here (in words, next to each part) and validated
 * again in full by the server, which stores it as a new version.
 */
export function WorkflowBuilder({
  workflowId,
  name,
  definition,
  options: o,
}: {
  workflowId: string | null;
  name: string;
  definition: WorkflowDefinition | null;
  options: Options;
}) {
  const [{ draft: start, notices }] = useState(() =>
    initialDraft(definition, o),
  );
  const [d, setD] = useState<Draft>(start);
  const [tried, setTried] = useState(false);
  const [preview, setPreview] = useState<{
    for: string;
    result: PreviewResult;
  } | null>(null);
  const [previewing, startPreview] = useTransition();

  const update = (fn: (draft: Draft) => void) =>
    setD((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });

  const trigger = d.trigger.type;
  const lead = subjectOf(trigger) === "LEAD";
  const problems = useMemo(() => checkDraft(d, o), [d, o]);
  const json = useMemo(() => JSON.stringify(serialize(d)), [d]);
  const shown = (at: string) => (tried ? problems.get(at) : undefined);
  const allowedFields = conditionFieldsFor(trigger);
  const allowedSteps = stepTypesFor(trigger);

  const setTrigger = (type: TriggerType) =>
    update((x) => {
      x.trigger = {
        type,
        ...(isScanTrigger(type)
          ? {
              days: isScanTrigger(x.trigger.type)
                ? (x.trigger.days ?? DAYS[type].initial)
                : DAYS[type].initial,
            }
          : {}),
      };
      // Drop what can't apply to the new trigger (the summary shows the result).
      const fields = conditionFieldsFor(type);
      const isLead = subjectOf(type) === "LEAD";
      x.conditions = x.conditions.filter(
        (c) =>
          fields.includes(c.field) &&
          (c.field !== "segment" ||
            !c.value ||
            o.segments.find((s) => s.id === c.value)?.entity ===
              (isLead ? "LEAD" : "MEMBER")),
      );
      const exits = exitsFor(type);
      x.exitWhen = x.exitWhen.filter((e) => exits.includes(e));
    });

  const usedConditionChoices = new Set(
    d.conditions.map((c) =>
      c.field === "amountMinor" ? `amount_${c.op}` : c.field,
    ),
  );
  const conditionChoices = allowedFields
    .flatMap((f) =>
      f === "amountMinor"
        ? [
            { value: "amount_gte", label: "Amount is at least…" },
            { value: "amount_lte", label: "Amount is at most…" },
          ]
        : [{ value: f, label: `${CONDITION_LABELS[f]} is…` }],
    )
    .filter((c) => !usedConditionChoices.has(c.value));

  const runPreview = () =>
    startPreview(async () => {
      const result = await previewWorkflowAction(json);
      setPreview({ for: json, result });
    });

  const problemList = [...problems.entries()];

  return (
    <ActionForm
      action={saveWorkflowAction}
      className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      onSubmit={(e) => {
        if (problems.size) {
          e.preventDefault();
          setTried(true);
          document
            .getElementById("workflow-problems")
            ?.scrollIntoView({ block: "center" });
        }
      }}
      data-testid="workflow-builder"
    >
      {workflowId && (
        <input type="hidden" name="workflowId" value={workflowId} />
      )}
      <input type="hidden" name="definition" value={json} />

      <div className="flex min-w-0 flex-col gap-4">
        {notices.map((n) => (
          <Alert key={n} tone="info">
            {n}
          </Alert>
        ))}
        <FormField
          label="Workflow name"
          name="name"
          defaultValue={name}
          required
          maxLength={80}
          placeholder="e.g. Welcome new members"
        />

        <Section
          n={1}
          icon={Zap}
          title="When this happens"
          hint="What starts the workflow. It runs once for each time this happens."
          testId="builder-trigger"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="wf-trigger" className="text-sm font-medium">
              Trigger
            </label>
            <select
              id="wf-trigger"
              value={trigger}
              onChange={(e) => setTrigger(e.target.value as TriggerType)}
              className="h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
            >
              {TRIGGER_GROUPS.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.triggers.map((t) => (
                    <option key={t} value={t}>
                      {TRIGGER_LABELS[t]}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          {isScanTrigger(trigger) && (
            <FormField
              label={DAYS[trigger].label}
              type="number"
              inputMode="numeric"
              min={0}
              max={365}
              className="w-28"
              hint={`${DAYS[trigger].hint} Checked every morning.`}
              value={
                d.trigger.days !== undefined && Number.isFinite(d.trigger.days)
                  ? d.trigger.days
                  : ""
              }
              onChange={(e) =>
                update(
                  (x) =>
                    void (x.trigger.days =
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value)),
                )
              }
            />
          )}
          {trigger === "retention.flagged" && (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-sm font-medium">
                Which risks? (none ticked = any)
              </legend>
              {(
                Object.entries(RETENTION_KIND_LABELS) as [
                  RetentionKindFilter,
                  string,
                ][]
              ).map(([k, label]) => (
                <label
                  key={k}
                  className="flex min-h-9 items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={d.trigger.retentionKinds?.includes(k) ?? false}
                    onChange={(e) =>
                      update((x) => {
                        const kinds = new Set(x.trigger.retentionKinds ?? []);
                        if (e.target.checked) kinds.add(k);
                        else kinds.delete(k);
                        x.trigger.retentionKinds = [...kinds];
                      })
                    }
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
          <p className="text-xs text-muted">
            About: {lead ? "a lead" : "a member"}.
          </p>
          <Problem messages={shown("trigger")} />
        </Section>

        <Section
          n={2}
          icon={Funnel}
          title="Only if (optional)"
          hint="Leave empty to run for everyone. When you add more than one, all must be true."
          testId="builder-conditions"
        >
          {d.conditions.map((c, i) => (
            <div
              key={`${c.field}-${c.field === "amountMinor" ? c.op : ""}`}
              className="flex flex-col gap-2 rounded-md border border-border p-3"
              data-testid="builder-condition"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  {CONDITION_LABELS[c.field]}
                  {c.field === "amountMinor"
                    ? c.op === "gte"
                      ? " (at least)"
                      : " (at most)"
                    : " is any of"}
                </span>
                <IconButton
                  icon={Trash2}
                  size="sm"
                  label={`Remove the ${CONDITION_LABELS[c.field].toLowerCase()} condition`}
                  onClick={() => update((x) => void x.conditions.splice(i, 1))}
                />
              </div>
              <ConditionFields
                c={c}
                o={o}
                lead={lead}
                trigger={trigger}
                set={(next) => update((x) => void (x.conditions[i] = next))}
              />
              <Problem messages={shown(`conditions.${i}`)} />
            </div>
          ))}
          {conditionChoices.length > 0 && (
            <select
              aria-label="Add a condition"
              value=""
              onChange={(e) => {
                const c = newCondition(e.target.value);
                if (c) update((x) => void x.conditions.push(c));
              }}
              className="h-10 w-full rounded-md border border-dashed border-border bg-surface px-3 text-sm sm:w-fit"
            >
              <option value="">+ Add a condition…</option>
              {conditionChoices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
        </Section>

        <Section
          n={3}
          icon={ListTodo}
          title="Then do this"
          hint="Steps run in order, top to bottom."
          testId="builder-steps"
        >
          <ol className="flex flex-col gap-3">
            {d.steps.map((s, i) => {
              const Icon = STEP_ICONS[s.type];
              return (
                <li
                  key={s.key}
                  className={cn(
                    "flex flex-col gap-3 rounded-md border border-border p-3",
                    shown(`steps.${i}`) && "border-danger",
                  )}
                  data-testid="builder-step"
                >
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="grid size-7 shrink-0 place-items-center rounded-full bg-foreground/5 text-xs font-semibold"
                    >
                      {i + 1}
                    </span>
                    <Icon
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted"
                    />
                    <h3 className="min-w-0 flex-1 text-sm leading-tight font-semibold break-words">
                      <span className="sr-only">Step {i + 1}: </span>
                      {STEP_LABELS[s.type]}
                    </h3>
                    <IconButton
                      icon={ArrowUp}
                      size="sm"
                      label={`Move step ${i + 1} up`}
                      disabled={i === 0}
                      onClick={() =>
                        update((x) => {
                          [x.steps[i - 1], x.steps[i]] = [
                            x.steps[i]!,
                            x.steps[i - 1]!,
                          ];
                        })
                      }
                    />
                    <IconButton
                      icon={ArrowDown}
                      size="sm"
                      label={`Move step ${i + 1} down`}
                      disabled={i === d.steps.length - 1}
                      onClick={() =>
                        update((x) => {
                          [x.steps[i + 1], x.steps[i]] = [
                            x.steps[i]!,
                            x.steps[i + 1]!,
                          ];
                        })
                      }
                    />
                    <IconButton
                      icon={Trash2}
                      size="sm"
                      label={`Remove step ${i + 1}`}
                      onClick={() => update((x) => void x.steps.splice(i, 1))}
                    />
                  </div>
                  <StepFields
                    step={s}
                    o={o}
                    lead={lead}
                    set={(next) => update((x) => void (x.steps[i] = next))}
                  />
                  <Problem messages={shown(`steps.${i}`)} />
                </li>
              );
            })}
          </ol>
          {d.steps.length === 0 && (
            <p className="text-sm text-muted">
              No steps yet. Add the first one below, for example a WhatsApp
              message.
            </p>
          )}
          <Problem messages={shown("steps")} />
          {d.steps.length < MAX_STEPS ? (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Add a step</span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {STEP_ORDER.filter((t) => allowedSteps.includes(t)).map((t) => {
                  const Icon = STEP_ICONS[t];
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() =>
                        update((x) => void x.steps.push(newStep(t, lead)))
                      }
                      className="flex min-h-12 items-center gap-3 rounded-md border border-dashed border-border px-3 py-2 text-left hover:border-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <Icon
                        aria-hidden="true"
                        className="size-4 shrink-0 text-primary"
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-sm font-medium">
                          {STEP_LABELS[t]}
                        </span>
                        <span className="text-xs text-muted">
                          {STEP_HELP[t]}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">
              That&apos;s the most steps a workflow can have ({MAX_STEPS}).
            </p>
          )}
        </Section>

        <Section
          n={4}
          icon={CircleStop}
          title="Stop early when (optional)"
          hint="Checked before every step. For example, stop the reminders once they renew."
          testId="builder-exits"
        >
          <fieldset className="flex flex-col gap-1">
            <legend className="sr-only">Stop early when</legend>
            {exitsFor(trigger).map((e) => (
              <label
                key={e}
                className="flex min-h-9 items-center gap-2 text-sm"
              >
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={d.exitWhen.includes(e)}
                  onChange={(ev) =>
                    update((x) => {
                      x.exitWhen = ev.target.checked
                        ? [...x.exitWhen, e]
                        : x.exitWhen.filter((v) => v !== e);
                    })
                  }
                />
                {EXIT_LABELS[e]}
              </label>
            ))}
          </fieldset>
        </Section>
      </div>

      <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
        <Card className="flex flex-col gap-3" data-testid="builder-summary">
          <h2 className="text-base font-semibold">In plain words</h2>
          <dl className="flex flex-col gap-2 text-sm">
            <div>
              <dt className="text-xs font-medium text-muted uppercase">When</dt>
              <dd>{triggerText(d.trigger)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted uppercase">
                Only if
              </dt>
              <dd>
                {d.conditions.length
                  ? d.conditions
                      .map((c) =>
                        c.field === "amountMinor" && !Number.isFinite(c.value)
                          ? `Amount is ${c.op === "gte" ? "at least" : "at most"} ₹…`
                          : conditionText(c, o),
                      )
                      .join(", and ")
                  : `Every ${lead ? "lead" : "member"}`}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted uppercase">Then</dt>
              <dd>
                {d.steps.length ? (
                  <ol className="list-decimal pl-5">
                    {d.steps.map((s) => (
                      <li key={s.key}>
                        {s.type === "wait" && !Number.isFinite(s.hours)
                          ? "Wait …"
                          : stepText(s, o)}
                      </li>
                    ))}
                  </ol>
                ) : (
                  "Nothing yet"
                )}
              </dd>
            </div>
            {d.exitWhen.length > 0 && (
              <div>
                <dt className="text-xs font-medium text-muted uppercase">
                  Stops early when
                </dt>
                <dd>{exitText(d.exitWhen)}</dd>
              </div>
            )}
          </dl>
          <div id="workflow-problems" tabIndex={-1}>
            {problemList.length ? (
              <div
                className={cn(
                  "rounded-md border px-3 py-2 text-sm",
                  tried
                    ? "border-danger/30 bg-danger-soft"
                    : "border-border bg-background",
                )}
                role={tried ? "alert" : undefined}
              >
                <p className="font-medium">
                  {tried ? "Fix these to save:" : "Still to do:"}
                </p>
                <ul className="mt-1 list-disc pl-5">
                  {problemList.flatMap(([at, msgs]) =>
                    msgs.map((m) => (
                      <li key={`${at}${m}`}>
                        {whereLabel(at)}: {m}
                      </li>
                    )),
                  )}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-success">Ready to save.</p>
            )}
          </div>
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              disabled={problems.size > 0}
              loading={previewing}
              onClick={runPreview}
            >
              Check who it would have reached
            </Button>
            <p className="text-xs text-muted">
              Looks at the last 7 days. Nothing is sent.
            </p>
            {preview && (
              <div data-testid="builder-preview" aria-live="polite">
                {preview.for !== json ? (
                  <p className="text-xs text-muted">
                    You changed the workflow since this check. Check again.
                  </p>
                ) : preview.result.ok ? (
                  <div className="flex flex-col gap-1 text-sm">
                    <p>
                      Would have started <b>{preview.result.wouldStart}</b>{" "}
                      time(s)
                      {preview.result.triggered !== preview.result.wouldStart
                        ? ` (${preview.result.triggered - preview.result.wouldStart} left out by “Only if”)`
                        : ""}
                      .
                    </p>
                    {preview.result.rows.length > 0 && (
                      <ul className="flex flex-col gap-0.5 text-xs">
                        {preview.result.rows.map((r, i) => (
                          <li
                            key={i}
                            className={
                              r.passes ? "" : "text-muted line-through"
                            }
                          >
                            {r.name} · {r.when.slice(0, 10)}
                            {r.passes ? "" : " (left out)"}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-danger">
                    {preview.result.message}
                  </p>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1 border-t border-border pt-3">
            <SubmitButton>
              {workflowId ? "Save new version" : "Save workflow"}
            </SubmitButton>
            <p className="text-xs text-muted">
              {workflowId
                ? "Runs already going keep the version they started with."
                : "New workflows start switched off. Switch it on when you're happy."}
            </p>
          </div>
        </Card>
      </aside>
    </ActionForm>
  );
}
