import Link from "next/link";
import {
  listWebsiteLeads,
  WEBSITE_LEAD_KIND_LABELS,
  WEBSITE_LEAD_KINDS,
  WEBSITE_LEAD_STATUS_LABELS,
  WEBSITE_LEAD_STATUSES,
} from "@gym/core/website";
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
  StatCard,
} from "@gym/ui";
import type { Metadata } from "next";
import { at } from "@/lib/format";
import { services } from "@/lib/services";
import { requireAdmin } from "@/lib/session";
import {
  branchesText,
  DEVICE_LABEL,
  placeText,
  sourceText,
  STATUS_TONE,
} from "../labels";
import { WebsiteTabs } from "../website-tabs";

export const metadata: Metadata = { title: "Website leads" };

export default async function WebsiteLeadsPage({
  searchParams,
}: PageProps<"/website/leads">) {
  const { ctx } = await requireAdmin("/website/leads");
  if (!ctx.permissions.has("platform.website.view"))
    return (
      <EmptyState
        title="No access"
        description="Ask a Super Admin for website access."
      />
    );
  const sp = await searchParams;
  const data = await listWebsiteLeads(services().db, ctx, sp);
  const f = data.filters;
  const hrefFor = (page: number) =>
    `/website/leads?${new URLSearchParams({
      ...(f.status ? { status: f.status } : {}),
      ...(f.kind ? { kind: f.kind } : {}),
      ...(f.q ? { q: f.q } : {}),
      page: String(page),
    })}`;
  const anyFilter = !!(f.status || f.kind || f.q);
  const allLeads = Object.values(data.counts).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHeader
        title="Website"
        description="Demo and contact requests from the Zemmer website, and who visits it."
      />
      <WebsiteTabs current="/website/leads" />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="New (not contacted yet)" value={data.counts.NEW} />
        <StatCard
          label="Being followed up"
          value={data.counts.CONTACTED + data.counts.DEMO_BOOKED}
        />
        <StatCard label="Signed up" value={data.counts.WON} tone="success" />
        <StatCard label="All leads" value={allLeads} />
      </div>

      <form
        method="get"
        className="mb-4 flex flex-wrap items-end gap-3"
        aria-label="Filter leads"
      >
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Search</span>
          <input
            name="q"
            defaultValue={f.q ?? ""}
            placeholder="Name, email, phone, gym, city"
            className="h-10 w-64 max-w-full rounded-md border border-border bg-surface px-3"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Status</span>
          <select
            name="status"
            defaultValue={f.status ?? ""}
            className="h-10 rounded-md border border-border bg-surface px-2"
          >
            <option value="">Any status</option>
            {WEBSITE_LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {WEBSITE_LEAD_STATUS_LABELS[s]} ({data.counts[s]})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Form</span>
          <select
            name="kind"
            defaultValue={f.kind ?? ""}
            className="h-10 rounded-md border border-border bg-surface px-2"
          >
            <option value="">Any form</option>
            {WEBSITE_LEAD_KINDS.map((k) => (
              <option key={k} value={k}>
                {WEBSITE_LEAD_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="outline">
          Apply
        </Button>
        {anyFilter && (
          <Link
            href="/website/leads"
            className="pb-2 text-sm text-primary underline"
          >
            Clear
          </Link>
        )}
      </form>

      <DataTable
        caption="Website leads"
        rows={data.rows}
        rowKey={(l) => l.id}
        empty={
          <EmptyState
            title={anyFilter ? "No leads match" : "No website leads yet"}
            description={
              anyFilter
                ? "Try another search or clear the filters."
                : "When someone sends “Book a demo” or the contact form on the website, it shows up here."
            }
          />
        }
        columns={[
          {
            key: "who",
            header: "Who",
            cell: (l) => (
              <Link
                href={`/website/leads/${l.id}`}
                className="block font-medium text-primary underline"
              >
                {l.name ?? l.email}
                <span className="block text-sm font-normal text-muted no-underline">
                  {[l.gymName, l.gymCity].filter(Boolean).join(" · ") ||
                    l.email}
                </span>
              </Link>
            ),
          },
          {
            key: "contact",
            header: "Contact",
            hideOnMobile: true,
            cell: (l) => (
              <span className="text-sm">
                {l.phone && (
                  <a className="block underline" href={`tel:${l.phone}`}>
                    {l.phone}
                  </a>
                )}
                <a
                  className="block break-all underline"
                  href={`mailto:${l.email}`}
                >
                  {l.email}
                </a>
              </span>
            ),
          },
          {
            key: "form",
            header: "Form",
            hideOnMobile: true,
            cell: (l) => (
              <span className="text-sm">
                {WEBSITE_LEAD_KIND_LABELS[l.kind]}
                {l.branches && (
                  <span className="block text-muted">
                    {branchesText(l.branches)}
                  </span>
                )}
              </span>
            ),
          },
          {
            key: "from",
            header: "From",
            hideOnMobile: true,
            cell: (l) => (
              <span className="text-sm">
                {sourceText(l)}
                <span className="block text-muted">
                  {placeText(l)}
                  {l.deviceType
                    ? ` · ${DEVICE_LABEL[l.deviceType] ?? l.deviceType}`
                    : ""}
                </span>
              </span>
            ),
          },
          {
            key: "when",
            header: "Received",
            cell: (l) => <span className="text-sm">{at(l.createdAt)}</span>,
          },
          {
            key: "status",
            header: "Status",
            cell: (l) => (
              <Badge tone={STATUS_TONE[l.status]}>
                {WEBSITE_LEAD_STATUS_LABELS[l.status]}
              </Badge>
            ),
          },
        ]}
      />
      <Pagination
        page={data.page}
        pageSize={data.pageSize}
        total={data.total}
        hrefFor={hrefFor}
      />
    </>
  );
}
