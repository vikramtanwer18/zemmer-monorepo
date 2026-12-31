import { Tabs } from "@gym/ui";

export function WebsiteTabs({ current }: { current: string }) {
  return (
    <Tabs
      label="Website"
      current={current}
      items={[
        { href: "/website/leads", label: "Leads" },
        { href: "/website/traffic", label: "Visitors" },
      ]}
    />
  );
}
