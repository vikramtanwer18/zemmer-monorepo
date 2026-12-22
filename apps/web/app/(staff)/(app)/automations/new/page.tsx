import { automationEditorOptions } from "@gym/core/automation";
import { hasPermission, isTenantWritable } from "@gym/core/authz";
import { PageHeader } from "@gym/ui";
import type { Metadata } from "next";
import { NoAccess } from "@/components/no-access";
import { orUpgrade, UpgradeNotice } from "@/components/upgrade-notice";
import { services } from "@/lib/services";
import { requireReady } from "@/lib/session";
import { AutomationsTabs } from "../automations-tabs";
import { WorkflowBuilder } from "../workflow-builder";

export const metadata: Metadata = { title: "New workflow" };

export default async function NewWorkflowPage() {
  const { ctx } = await requireReady("/automations/new");
  if (!hasPermission(ctx, "automations.manage") || !isTenantWritable(ctx))
    return <NoAccess />;
  const options = await orUpgrade(
    automationEditorOptions(services().deps, ctx),
  );
  if (!options)
    return <UpgradeNotice title="Automations" feature="Automations" />;
  return (
    <>
      <PageHeader
        title="New workflow"
        description="Pick what starts it, then add the steps. Quicker: install a ready-made one from the Automations page and adjust it."
      />
      <AutomationsTabs current="/automations" showWorkflows />
      <WorkflowBuilder
        workflowId={null}
        name=""
        definition={null}
        options={options}
      />
    </>
  );
}
