import Link from "next/link";
import {
  TRAFFIC_RANGES,
  websiteTraffic,
  type TrafficRow,
} from "@gym/core/website";
import {
  Card,
  CardTitle,
  DataTable,
  EmptyState,
  PageHeader,
  StatCard,
} from "@gym/ui";
import type { Metadata } from "next";
import { at } from "@/lib/format";
import { services } from "@/lib/services";
import { requireAdmin } from "@/lib/session";
import { countryName, DEVICE_LABEL, placeText, sourceText } from "../labels";
import { WebsiteTabs } from "../website-tabs";

export const metadata: Metadata = { title: "Website visitors" };

const nf = new Intl.NumberFormat("en-IN");
const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });

/** Visitors per day: one series, one hue, hover shows the numbers; the table below is the same data. */
function DailyChart({
  series,
}: {
  series: { day: string; views: number; visitors: number }[];
}) {
  const max = Math.max(1, ...series.map((d) => d.visitors));
  const total = series.reduce((s, d) => s + d.visitors, 0);
  const ticks = [0, Math.floor((series.length - 1) / 2), series.length - 1];
  return (
    <figure>
      <div className="flex gap-2">
        <div
          className="flex h-48 flex-col justify-between text-right text-xs text-muted tabular-nums"
          aria-hidden
        >
          <span>{nf.format(max)}</span>
          <span>0</span>
        </div>
        <div
          role="img"
          aria-label={`Visitors per day, ${shortDay(series[0]!.day)} to ${shortDay(series.at(-1)!.day)}: ${nf.format(total)} in all, busiest day ${nf.format(max)}.`}
          className="relative flex h-48 flex-1 items-end gap-[2px] border-b border-border"
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-border"
            aria-hidden
          />
          {series.map((d) => (
            <div
              key={d.day}
              className="group relative flex h-full flex-1 items-end"
              title={`${shortDay(d.day)}: ${nf.format(d.visitors)} visitors, ${nf.format(d.views)} page views`}
            >
              <div
                className="w-full rounded-t-[4px] bg-primary transition-opacity group-hover:opacity-80"
                style={{
                  height: d.visitors
                    ? `${Math.max((d.visitors / max) * 100, 2)}%`
                    : 0,
                }}
              />
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-surface px-2 py-1 text-xs shadow-sm group-hover:block">
                <span className="font-medium">{shortDay(d.day)}</span>
                <br />
                {nf.format(d.visitors)} visitors · {nf.format(d.views)} views
              </div>
            </div>
          ))}
        </div>
      </div>
      <div
        className="mt-1 flex justify-between pl-8 text-xs text-muted"
        aria-hidden
      >
        {ticks.map((i, n) => (
          <span key={n}>{shortDay(series[i]!.day)}</span>
        ))}
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-primary">
          Show as a table
        </summary>
        <table className="mt-2 w-full max-w-md text-left">
          <thead>
            <tr className="text-muted">
              <th className="py-1 font-normal">Day</th>
              <th className="py-1 text-right font-normal">Visitors</th>
              <th className="py-1 text-right font-normal">Page views</th>
            </tr>
          </thead>
          <tbody>
            {series.map((d) => (
              <tr key={d.day} className="border-t border-border">
                <td className="py-1">{shortDay(d.day)}</td>
                <td className="py-1 text-right tabular-nums">
                  {nf.format(d.visitors)}
                </td>
                <td className="py-1 text-right tabular-nums">
                  {nf.format(d.views)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** A ranked list: name, a thin bar for visitors, visitors and views as numbers. */
function Ranked({
  title,
  rows,
  label = (r) => r.label,
}: {
  title: string;
  rows: TrafficRow[];
  label?: (r: TrafficRow) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.visitors));
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted">No visits yet.</p>
      ) : (
        <table className="mt-2 w-full table-fixed text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 font-normal">
                <span className="sr-only">{title}</span>
              </th>
              <th className="w-20 py-1 text-right font-normal">Visitors</th>
              <th className="w-16 py-1 text-right font-normal">Views</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.label}
                title={`${label(r)}: ${nf.format(r.visitors)} visitors, ${nf.format(r.views)} views`}
              >
                <td className="py-1.5 pr-2">
                  <span className="block truncate">{label(r)}</span>
                  <span
                    className="mt-1 block h-1.5 rounded-full bg-foreground/5"
                    aria-hidden
                  >
                    <span
                      className="block h-full rounded-full bg-primary"
                      style={{ width: `${(r.visitors / max) * 100}%` }}
                    />
                  </span>
                </td>
                <td className="py-1.5 text-right align-top tabular-nums">
                  {nf.format(r.visitors)}
                </td>
                <td className="py-1.5 text-right align-top tabular-nums text-muted">
                  {nf.format(r.views)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export default async function WebsiteTrafficPage({
  searchParams,
}: PageProps<"/website/traffic">) {
  const { ctx } = await requireAdmin("/website/traffic");
  if (!ctx.permissions.has("platform.website.view"))
    return (
      <EmptyState
        title="No access"
        description="Ask a Super Admin for website access."
      />
    );
  const sp = await searchParams;
  const t = await websiteTraffic(services().db, ctx, sp);
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

  return (
    <>
      <PageHeader
        title="Website"
        description="Demo and contact requests from the Zemmer website, and who visits it."
      />
      <WebsiteTabs current="/website/traffic" />
      <nav
        aria-label="Date range"
        className="mb-4 flex flex-wrap items-center gap-2 text-sm"
      >
        <span className="text-muted">Show:</span>
        {TRAFFIC_RANGES.map((d) => (
          <Link
            key={d}
            href={`/website/traffic?days=${d}`}
            aria-current={t.days === d ? "page" : undefined}
            className={
              t.days === d
                ? "rounded-md bg-primary px-3 py-1.5 text-primary-foreground"
                : "rounded-md border border-border bg-surface px-3 py-1.5 hover:bg-background"
            }
          >
            Last {d} days
          </Link>
        ))}
        <span className="text-muted">
          ({shortDay(t.from)} – {shortDay(t.to)}, India time)
        </span>
      </nav>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="Visitors today" value={nf.format(t.totals.today)} />
        <StatCard
          label={`Visitors, ${t.days} days`}
          value={nf.format(t.totals.visitors)}
          hint="Counted once per person per day"
        />
        <StatCard label="Page views" value={nf.format(t.totals.views)} />
        <StatCard
          label="Pages per visitor"
          value={t.totals.pagesPerVisitor.toFixed(1)}
        />
        <StatCard
          label="Leads"
          value={nf.format(t.totals.leads)}
          hint={
            t.totals.visitors
              ? `${pct(t.totals.leadRate)} of visitors`
              : undefined
          }
        />
      </div>

      {t.totals.views === 0 ? (
        <EmptyState
          title="No visits recorded yet"
          description="Once the website's visit tracking is switched on (WEBSITE_INGEST_URL and WEBSITE_INGEST_KEY on the website), every page view shows up here within seconds."
        />
      ) : (
        <>
          <Card className="mb-6">
            <CardTitle>Visitors per day</CardTitle>
            <div className="mt-4">
              <DailyChart series={t.series} />
            </div>
          </Card>
          <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Ranked
              title="Countries"
              rows={t.countries}
              label={(r) =>
                r.label === "Unknown"
                  ? "Unknown"
                  : (countryName(r.label) ?? r.label)
              }
            />
            <Ranked title="Cities" rows={t.cities} />
            <Ranked
              title="Devices"
              rows={t.devices}
              label={(r) => DEVICE_LABEL[r.label] ?? r.label}
            />
            <Ranked title="Operating systems" rows={t.os} />
            <Ranked title="Browsers" rows={t.browsers} />
            <Ranked title="Where they came from" rows={t.sources} />
            <Ranked title="Top pages" rows={t.pages} />
          </div>
        </>
      )}

      <h2 className="mb-1 text-base font-semibold">
        Visitors who shared their location ({nf.format(t.locationCount)})
      </h2>
      <p className="mb-3 text-sm text-muted">
        The website asks each visitor; only those who press Allow (and allow it
        in the browser) appear here, with their IP address. Position is rounded
        to about 100 m.
      </p>
      <div className="mb-8">
        <DataTable
          caption="Visitors who shared their location"
          rows={t.locations}
          rowKey={(l) => l.id}
          empty={
            <EmptyState
              title="Nobody has shared their location yet"
              description="When a visitor allows it on the website, their location and IP address show up here."
            />
          }
          columns={[
            {
              key: "when",
              header: "When",
              cell: (l) => <span className="text-sm">{at(l.occurredAt)}</span>,
            },
            {
              key: "place",
              header: "Location",
              cell: (l) => (
                <span className="text-sm">
                  {[l.area, l.city, l.region, countryName(l.country)]
                    .filter(Boolean)
                    .join(", ") || "Place name not found"}
                  {l.postcode && (
                    <span className="block text-muted">PIN {l.postcode}</span>
                  )}
                  <a
                    className="block text-primary underline"
                    href={`https://www.google.com/maps?q=${l.latitude},${l.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {l.latitude.toFixed(3)}, {l.longitude.toFixed(3)} · map
                  </a>
                  {l.accuracyM !== null && (
                    <span className="block text-muted">
                      accurate to about {nf.format(l.accuracyM)} m
                    </span>
                  )}
                </span>
              ),
            },
            {
              key: "ip",
              header: "IP address",
              cell: (l) => (
                <span className="font-mono text-sm break-all">
                  {l.ip ?? "—"}
                </span>
              ),
            },
            {
              key: "device",
              header: "Device",
              hideOnMobile: true,
              cell: (l) => (
                <span className="text-sm">
                  {DEVICE_LABEL[l.deviceType] ?? l.deviceType}
                  <span className="block text-muted">
                    {[l.os, l.browser].filter(Boolean).join(" · ") || "—"}
                  </span>
                </span>
              ),
            },
            {
              key: "page",
              header: "Page",
              hideOnMobile: true,
              cell: (l) => <span className="text-sm break-all">{l.path}</span>,
            },
          ]}
        />
      </div>

      <h2 className="mb-3 text-base font-semibold">Latest visits</h2>
      <DataTable
        caption="Latest visits"
        rows={t.recent}
        rowKey={(v) => v.id}
        empty={<EmptyState title="No visits yet" />}
        columns={[
          {
            key: "when",
            header: "When",
            cell: (v) => <span className="text-sm">{at(v.occurredAt)}</span>,
          },
          {
            key: "page",
            header: "Page",
            cell: (v) => <span className="text-sm break-all">{v.path}</span>,
          },
          {
            key: "where",
            header: "Location",
            cell: (v) => <span className="text-sm">{placeText(v)}</span>,
          },
          {
            key: "device",
            header: "Device",
            hideOnMobile: true,
            cell: (v) => (
              <span className="text-sm">
                {DEVICE_LABEL[v.deviceType] ?? v.deviceType}
                <span className="block text-muted">
                  {[v.os, v.browser].filter(Boolean).join(" · ") || "—"}
                </span>
              </span>
            ),
          },
          {
            key: "source",
            header: "Came from",
            hideOnMobile: true,
            cell: (v) => <span className="text-sm">{sourceText(v)}</span>,
          },
        ]}
      />
      <p className="mt-4 text-xs text-muted">
        Privacy: no cookies. IP addresses and exact positions are stored only
        for visitors who allowed location sharing. For everyone else, location
        comes from the website host (country and city level) and the visitor id
        changes every day, so people can't be followed across days.
      </p>
    </>
  );
}
