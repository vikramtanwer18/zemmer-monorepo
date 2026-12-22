import type { AutomationEditorOptions } from "@gym/core/automation";
import {
  EXIT_LABELS,
  RETENTION_KIND_LABELS,
  TRIGGER_LABELS,
  type Condition,
  type ExitWhen,
  type Step,
  type TriggerType,
} from "@gym/core/automation/definition";

/**
 * Workflows in plain words ("2 days before a membership ends", "Send WhatsApp “renewal”").
 * Pure functions, used by the builder (client) and the workflow page (server).
 */

export type Names = Pick<
  AutomationEditorOptions,
  | "templates"
  | "previousTemplates"
  | "stages"
  | "staff"
  | "branches"
  | "plans"
  | "leadSources"
  | "segments"
>;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function hoursText(hours: number): string {
  return hours > 0 && hours % 24 === 0
    ? plural(hours / 24, "day")
    : plural(hours, "hour");
}

export function rupeesText(minor: number): string {
  return `₹${(minor / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function triggerText(trigger: {
  type: TriggerType;
  days?: number;
  retentionKinds?: readonly string[];
}): string {
  const d = trigger.days ?? 0;
  switch (trigger.type) {
    case "membership.expiring":
      return d === 0
        ? "On the last day of a membership (not renewed yet)"
        : `${plural(d, "day")} before a membership ends (not renewed yet)`;
    case "membership.expired":
      return d === 0
        ? "The day after a membership ended (not renewed)"
        : `${plural(d, "day")} after a membership ended (not renewed)`;
    case "payment.overdue":
      return d === 0
        ? "An invoice is still unpaid on its due date"
        : `An invoice is ${plural(d, "day")} overdue`;
    case "retention.flagged": {
      const kinds = (trigger.retentionKinds ?? []).map(
        (k) => RETENTION_KIND_LABELS[k as keyof typeof RETENTION_KIND_LABELS],
      );
      return kinds.length
        ? `A member is flagged at risk (${kinds.join(", ").toLowerCase()})`
        : TRIGGER_LABELS[trigger.type];
    }
    default:
      return TRIGGER_LABELS[trigger.type];
  }
}

const nameOf = (list: { id: string; name: string }[], id: string) =>
  list.find((x) => x.id === id)?.name ?? "(removed)";

const orList = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;

export function conditionText(c: Condition, n: Names): string {
  switch (c.field) {
    case "branch":
      return `Branch is ${orList(c.value.map((id) => nameOf(n.branches, id)))}`;
    case "plan":
      return `Plan is ${orList(c.value.map((id) => nameOf(n.plans, id)))}`;
    case "leadSource":
      return `Lead source is ${orList(c.value.map((id) => nameOf(n.leadSources, id)))}`;
    case "amountMinor":
      return `Amount is ${c.op === "gte" ? "at least" : "at most"} ${rupeesText(c.value)}`;
    case "segment":
      return `In the audience “${nameOf(n.segments, c.value)}”`;
  }
}

export function templateName(id: string, n: Names): string | null {
  return (
    n.templates.find((t) => t.id === id)?.name ??
    n.previousTemplates.find((t) => t.id === id)?.name ??
    null
  );
}

const staffName = (n: Names, userId?: string) =>
  n.staff.find((s) => s.userId === userId)?.name ?? "(pick someone)";

const quote = (s: string) => (s.trim() ? `: “${s.trim()}”` : "");

export function stepText(s: Step, n: Names): string {
  switch (s.type) {
    case "wait":
      return `Wait ${hoursText(s.hours)}`;
    case "send_template": {
      const name = templateName(s.templateId, n);
      return name ? `Send WhatsApp “${name}”` : "Send a WhatsApp template";
    }
    case "create_task": {
      const who =
        s.assignTo === "LEAD_OWNER"
          ? "the lead's owner"
          : s.assignTo === "USER"
            ? staffName(n, s.userId)
            : "nobody yet";
      const due = s.dueInHours === 0 ? "now" : `in ${hoursText(s.dueInHours)}`;
      return `Create a task${quote(s.title)} (due ${due}, for ${who})`;
    }
    case "assign_staff":
      return s.mode === "ROUND_ROBIN"
        ? "Give the lead to the next staff member in turn"
        : `Give the lead to ${staffName(n, s.userId)}`;
    case "notify": {
      const to =
        s.to === "OWNERS"
          ? "the owners"
          : s.to === "BRANCH_MANAGERS"
            ? "the branch managers"
            : "the lead's owner";
      return `Notify ${to} in the app${quote(s.message)}`;
    }
    case "owner_alert":
      return `Alert the owners (app and email)${quote(s.message)}`;
    case "update_lead_stage":
      return `Move the lead to “${nameOf(n.stages, s.stageId)}”`;
    case "approval":
      return `Pause until someone approves${quote(s.note)}`;
  }
}

export function exitText(exits: readonly ExitWhen[]): string {
  return exits.map((e) => EXIT_LABELS[e].toLowerCase()).join(", or ");
}
