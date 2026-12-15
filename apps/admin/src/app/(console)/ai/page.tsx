import { getAiProviderForAdmin } from "@gym/core/copilot";
import {
  ActionForm,
  Alert,
  Badge,
  CheckboxField,
  ConfirmDialog,
  DataTable,
  EmptyState,
  FormField,
  PageHeader,
  SubmitButton,
} from "@gym/ui";
import type { Metadata } from "next";
import { Notices } from "@/lib/notices";
import { services } from "@/lib/services";
import { requireAdmin } from "@/lib/session";
import {
  activateAiProviderAction,
  createAiProviderAction,
  deleteAiProviderAction,
  testAiProviderAction,
  updateAiProviderAction,
  updateCopilotSettingsAction,
} from "./actions";

export const metadata: Metadata = { title: "AI provider" };

type Provider = Awaited<
  ReturnType<typeof getAiProviderForAdmin>
>["providers"][number];

const when = (d: Date) =>
  `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** URL, model, key, timeout and answer length: the same fields to add or edit a provider. */
function ConnectionFields({ p }: { p?: Provider }) {
  return (
    <>
      <FormField
        label="Provider name"
        name="label"
        defaultValue={p?.label ?? ""}
        placeholder="e.g. OpenRouter"
        required
        hint="Shown to platform admins only."
      />
      <FormField
        label="API base URL"
        name="baseUrl"
        type="url"
        defaultValue={p?.baseUrl ?? ""}
        placeholder="https://openrouter.ai/api/v1"
        required
        hint="Any Chat Completions-compatible endpoint, e.g. OpenAI https://api.openai.com/v1, OpenRouter https://openrouter.ai/api/v1. https only (http only for a model on this machine)."
      />
      <FormField
        label="Model id"
        name="model"
        defaultValue={p?.model ?? ""}
        placeholder="e.g. gpt-4.1-mini (OpenRouter: openai/gpt-4.1-mini)"
        required
      />
      <FormField
        label="API key"
        name="apiKey"
        type="password"
        autoComplete="off"
        placeholder={
          p?.hasKey
            ? `Stored (${p.apiKeyHint}). Leave blank to keep it.`
            : "Paste the key"
        }
        hint='Write "none" for a local server that needs no key. Stored encrypted, never shown again.'
      />
      <div className="grid grid-cols-2 gap-4">
        <FormField
          label="Timeout (ms)"
          name="timeoutMs"
          type="number"
          min={1000}
          max={120000}
          defaultValue={p?.timeoutMs ?? 30000}
          required
        />
        <FormField
          label="Max answer tokens"
          name="maxTokens"
          type="number"
          min={100}
          max={8000}
          defaultValue={p?.maxTokens ?? 800}
          required
          hint="800–1,500 keeps answers short and cheap."
        />
      </div>
    </>
  );
}

function TestStatus({ p }: { p: Provider }) {
  if (!p.lastTestedAt) return <Badge tone="warning">Not tested</Badge>;
  if (!p.lastTestOk) return <Badge tone="danger">Test failed</Badge>;
  return p.supportsTools === false ? (
    <Badge tone="warning">Works (fallback mode)</Badge>
  ) : (
    <Badge tone="success">Test passed</Badge>
  );
}

function ProviderCard({ p, canEdit }: { p: Provider; canEdit: boolean }) {
  return (
    <section
      aria-labelledby={`prov-${p.id}`}
      className={`rounded-lg border bg-surface p-4 ${p.active ? "border-primary" : "border-border"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            id={`prov-${p.id}`}
            className="flex flex-wrap items-center gap-2 font-semibold"
          >
            {p.label}
            {p.active && <Badge tone="info">Active</Badge>}
            <TestStatus p={p} />
          </h3>
          <p className="mt-1 break-all text-sm text-muted">
            {p.baseUrl} · <span className="font-mono">{p.model}</span> · key{" "}
            {p.apiKeyHint ?? "none"}
          </p>
          {p.lastTestedAt && (
            <p className="mt-1 text-xs text-muted">
              {p.lastTestMessage} ({when(p.lastTestedAt)})
            </p>
          )}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <ActionForm action={testAiProviderAction}>
              <input type="hidden" name="providerId" value={p.id} />
              <SubmitButton variant="outline" size="sm">
                Test connection
              </SubmitButton>
            </ActionForm>
            {!p.active && (
              <ActionForm action={activateAiProviderAction}>
                <input type="hidden" name="providerId" value={p.id} />
                <SubmitButton size="sm" disabled={p.lastTestOk !== true}>
                  Make active
                </SubmitButton>
              </ActionForm>
            )}
            {!p.active && (
              <ConfirmDialog
                trigger="Remove"
                title={`Remove ${p.label}?`}
                description="Its settings and stored key are deleted. The active provider is not affected."
                confirmLabel="Remove"
                formAction={deleteAiProviderAction}
                fields={{ providerId: p.id }}
              />
            )}
          </div>
        )}
      </div>
      {canEdit && !p.active && p.lastTestOk !== true && (
        <p className="mt-2 text-xs text-muted">
          Test it first: only a provider whose test passed can be made active.
        </p>
      )}
      {canEdit && (
        <details className="mt-3">
          <summary className="text-sm font-medium text-primary">Edit</summary>
          <ActionForm
            action={updateAiProviderAction}
            className="mt-3 flex max-w-xl flex-col gap-4"
          >
            <input type="hidden" name="providerId" value={p.id} />
            <ConnectionFields p={p} />
            {p.active && (
              <p className="text-xs text-muted">
                This is the active provider. Changing its URL, model or key
                switches the Copilot off until it passes its test again. To
                switch with no pause, add the new one, test it, then make it
                active.
              </p>
            )}
            <div>
              <SubmitButton variant="outline">Save changes</SubmitButton>
            </div>
          </ActionForm>
        </details>
      )}
    </section>
  );
}

export default async function AiProviderPage({
  searchParams,
}: PageProps<"/ai">) {
  const { ctx } = await requireAdmin("/ai");
  const {
    provider: active,
    providers,
    usage,
    usageSince,
  } = await getAiProviderForAdmin(services().deps, ctx);
  const canEdit = ctx.permissions.has("platform.settings.manage");
  const sp = await searchParams;
  return (
    <>
      <PageHeader
        title="AI provider"
        description="The OpenAI-compatible providers behind the gym Copilot. Keep several, test each, and switch the active one without a deploy or a pause. Keys are stored encrypted and never shown again."
      />
      <Notices sp={sp} />

      <section aria-labelledby="copilot-h" className="mb-10 max-w-xl">
        <h2 id="copilot-h" className="mb-3 text-base font-semibold">
          Copilot
        </h2>
        {active ? (
          <>
            <p className="mb-3 text-sm text-muted">
              Uses <strong className="text-foreground">{active.label}</strong> (
              {active.model}).{" "}
              {active.enabled
                ? "On for gyms whose plan includes it."
                : "Off: gyms see that the Copilot isn't available."}
            </p>
            <ActionForm
              action={updateCopilotSettingsAction}
              className="flex flex-col gap-4"
            >
              <fieldset disabled={!canEdit} className="flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    label="Questions per gym per minute"
                    name="tenantRatePerMinute"
                    type="number"
                    min={1}
                    max={120}
                    defaultValue={active.tenantRatePerMinute}
                    required
                    hint="And 10× that per day."
                  />
                  <FormField
                    label="Keep request logs (days)"
                    name="logRetentionDays"
                    type="number"
                    min={1}
                    max={365}
                    defaultValue={active.logRetentionDays}
                    required
                    hint="Logs hold tool names, timings and tokens only."
                  />
                </div>
                <CheckboxField
                  name="enabled"
                  label="Copilot switched on for gyms whose plan includes it"
                  hint="Needs a passing connection test of the active provider."
                  defaultChecked={active.enabled}
                />
              </fieldset>
              {canEdit && (
                <div>
                  <SubmitButton>Save Copilot settings</SubmitButton>
                </div>
              )}
            </ActionForm>
          </>
        ) : (
          <Alert tone="warning">
            No provider yet. Add one below; the first provider becomes the
            active one.
          </Alert>
        )}
      </section>

      <section aria-labelledby="providers-h" className="mb-10">
        <h2 id="providers-h" className="mb-3 text-base font-semibold">
          Providers
        </h2>
        {providers.length === 0 ? (
          <EmptyState
            title="No providers"
            description="Add an OpenAI-compatible provider below."
          />
        ) : (
          <div className="flex flex-col gap-4">
            {providers.map((p) => (
              <ProviderCard key={p.id} p={p} canEdit={canEdit} />
            ))}
          </div>
        )}
      </section>

      {canEdit && (
        <section aria-labelledby="add-h" className="mb-10 max-w-xl">
          <h2 id="add-h" className="mb-1 text-base font-semibold">
            Add a provider
          </h2>
          <p className="mb-3 text-sm text-muted">
            It's added without becoming active: the Copilot keeps using the
            current provider until you test the new one and make it active.
          </p>
          <ActionForm
            action={createAiProviderAction}
            resetOnSuccess
            className="flex flex-col gap-4"
          >
            <ConnectionFields />
            <div>
              <SubmitButton variant="outline">Add provider</SubmitButton>
            </div>
          </ActionForm>
        </section>
      )}

      <section className="mt-10" aria-labelledby="usage-h">
        <h2 id="usage-h" className="mb-3 text-base font-semibold">
          Usage since {usageSince.toISOString().slice(0, 10)}
        </h2>
        <DataTable
          columns={[
            { key: "tenant", header: "Gym", cell: (u) => u.tenant },
            {
              key: "requests",
              header: "Questions",
              cell: (u) => u.requests,
              className: "text-right tabular-nums",
            },
            {
              key: "fallbacks",
              header: "Fallback",
              cell: (u) => u.fallbacks,
              className: "text-right tabular-nums",
              hideOnMobile: true,
            },
            {
              key: "flagged",
              header: "Flagged numbers",
              cell: (u) => u.flagged,
              className: "text-right tabular-nums",
              hideOnMobile: true,
            },
            {
              key: "errors",
              header: "Errors",
              cell: (u) => u.errors,
              className: "text-right tabular-nums",
              hideOnMobile: true,
            },
            {
              key: "tokens",
              header: "Tokens (in / out)",
              cell: (u) =>
                `${u.promptTokens.toLocaleString("en-IN")} / ${u.completionTokens.toLocaleString("en-IN")}`,
              className: "text-right tabular-nums",
            },
          ]}
          rows={usage}
          rowKey={(u) => u.tenantId}
          empty={<EmptyState title="No Copilot questions this month" />}
        />
      </section>
    </>
  );
}
