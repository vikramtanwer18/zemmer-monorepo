import Link from "next/link";
import { isAppError } from "@gym/core/errors";
import {
  getWebsiteLead,
  WEBSITE_LEAD_KIND_LABELS,
  WEBSITE_LEAD_STATUS_LABELS,
  WEBSITE_LEAD_STATUSES,
} from "@gym/core/website";
import {
  ActionForm,
  Badge,
  Breadcrumbs,
  Card,
  CardTitle,
  EmptyState,
  PageHeader,
  SelectField,
  SubmitButton,
  TextareaField,
} from "@gym/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { at } from "@/lib/format";
import { services } from "@/lib/services";
import { requireAdmin } from "@/lib/session";
import { updateWebsiteLeadAction } from "../../actions";
import {
  branchesText,
  countryName,
  DEVICE_LABEL,
  membersText,
  placeText,
  slotText,
  STATUS_TONE,
} from "../../labels";

export const metadata: Metadata = { title: "Website lead" };

function Row({ label, value }: { label: string; value: ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="grid grid-cols-1 gap-0.5 py-2 sm:grid-cols-[11rem_1fr] sm:gap-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="break-words text-sm">{value}</dd>
    </div>
  );
}

export default async function WebsiteLeadPage({
  params,
}: PageProps<"/website/leads/[id]">) {
  const { id } = await params;
  const { ctx } = await requireAdmin(`/website/leads/${id}`);
  if (!ctx.permissions.has("platform.website.view"))
    return (
      <EmptyState
        title="No access"
        description="Ask a Super Admin for website access."
      />
    );
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { lead, others } = await getWebsiteLead(services().db, ctx, id).catch(
    (err) => {
      if (isAppError(err) && err.code === "NOT_FOUND") notFound();
      throw err;
    },
  );
  const canEdit = ctx.permissions.has("platform.website.manage");
  const utm = [
    lead.utmSource && `source: ${lead.utmSource}`,
    lead.utmMedium && `medium: ${lead.utmMedium}`,
    lead.utmCampaign && `campaign: ${lead.utmCampaign}`,
    lead.utmTerm && `term: ${lead.utmTerm}`,
    lead.utmContent && `content: ${lead.utmContent}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <Breadcrumbs
        items={[
          { href: "/website/leads", label: "Website leads" },
          { label: lead.name ?? lead.email },
        ]}
      />
      <PageHeader
        title={lead.name ?? lead.email}
        description={`${WEBSITE_LEAD_KIND_LABELS[lead.kind]} · received ${at(lead.createdAt)}`}
        actions={
          <Badge tone={STATUS_TONE[lead.status]}>
            {WEBSITE_LEAD_STATUS_LABELS[lead.status]}
          </Badge>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardTitle>Request</CardTitle>
            <dl className="mt-2 divide-y divide-border">
              <Row
                label="Phone"
                value={
                  lead.phone && (
                    <a className="underline" href={`tel:${lead.phone}`}>
                      {lead.phone}
                    </a>
                  )
                }
              />
              <Row
                label="Email"
                value={
                  <a className="underline" href={`mailto:${lead.email}`}>
                    {lead.email}
                  </a>
                }
              />
              <Row label="Gym" value={lead.gymName} />
              <Row label="Gym city" value={lead.gymCity} />
              <Row label="Branches" value={branchesText(lead.branches)} />
              <Row label="Members" value={membersText(lead.approxMembers)} />
              <Row
                label="Best time to call"
                value={slotText(lead.preferredSlot)}
              />
              <Row label="Topic" value={lead.topic} />
              <Row label="Plan they looked at" value={lead.plan} />
              <Row
                label="Message"
                value={
                  lead.message && (
                    <span className="whitespace-pre-wrap">{lead.message}</span>
                  )
                }
              />
            </dl>
          </Card>
          <Card>
            <CardTitle>Where they came from</CardTitle>
            <dl className="mt-2 divide-y divide-border">
              <Row label="Location (when sent)" value={placeText(lead)} />
              <Row
                label="Device"
                value={[
                  lead.deviceType &&
                    (DEVICE_LABEL[lead.deviceType] ?? lead.deviceType),
                  lead.os,
                  lead.browser,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
              <Row label="Form page" value={lead.sourcePage} />
              <Row label="First page they saw" value={lead.landingPage} />
              <Row
                label="Came from (referrer)"
                value={lead.referrer ?? "Direct / typed"}
              />
              <Row label="Campaign (UTM)" value={utm} />
              <Row label="Interest code" value={lead.interest} />
              <Row
                label="Country code"
                value={
                  lead.country &&
                  `${lead.country} (${countryName(lead.country)})`
                }
              />
            </dl>
          </Card>
          <Card>
            <CardTitle>Consent</CardTitle>
            <p className="mt-2 text-sm">{lead.consentText}</p>
            <p className="mt-1 text-sm text-muted">
              Agreed {at(lead.consentAt)}
            </p>
          </Card>
        </div>
        <div className="flex flex-col gap-6">
          <Card>
            <CardTitle>Follow-up</CardTitle>
            {canEdit ? (
              <ActionForm
                action={updateWebsiteLeadAction}
                className="mt-3 flex flex-col gap-3"
              >
                <input type="hidden" name="id" value={lead.id} />
                <SelectField
                  label="Status"
                  name="status"
                  defaultValue={lead.status}
                  options={WEBSITE_LEAD_STATUSES.map((s) => ({
                    value: s,
                    label: WEBSITE_LEAD_STATUS_LABELS[s],
                  }))}
                />
                <TextareaField
                  label="Notes"
                  name="notes"
                  rows={5}
                  maxLength={2000}
                  defaultValue={lead.notes ?? ""}
                  hint="Only the platform team sees these."
                />
                <SubmitButton>Save</SubmitButton>
              </ActionForm>
            ) : (
              <p className="mt-2 text-sm text-muted">
                {lead.notes ?? "No notes yet."} Only a Super Admin can change
                the status.
              </p>
            )}
            {lead.statusChangedAt && (
              <p className="mt-3 text-sm text-muted">
                Status last changed {at(lead.statusChangedAt)}
              </p>
            )}
          </Card>
          {others.length > 0 && (
            <Card>
              <CardTitle>Earlier requests from this email</CardTitle>
              <ul className="mt-2 flex flex-col gap-2 text-sm">
                {others.map((o) => (
                  <li key={o.id}>
                    <Link
                      className="text-primary underline"
                      href={`/website/leads/${o.id}`}
                    >
                      {WEBSITE_LEAD_KIND_LABELS[o.kind]} · {at(o.createdAt)}
                    </Link>{" "}
                    <Badge tone={STATUS_TONE[o.status]}>
                      {WEBSITE_LEAD_STATUS_LABELS[o.status]}
                    </Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
