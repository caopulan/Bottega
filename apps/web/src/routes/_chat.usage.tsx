import { createFileRoute } from "@tanstack/react-router";

import { UsagePage } from "../components/usage/UsagePage";

export const Route = createFileRoute("/_chat/usage")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...(search.tab === "tokenFlow" ? { tab: "tokenFlow" as const } : {}),
    ...(typeof search.machine === "string" ? { machine: search.machine } : {}),
  }),
  component: UsageRoute,
});

function UsageRoute() {
  const search = Route.useSearch();
  return (
    <UsagePage
      key={JSON.stringify([search.tab, search.machine])}
      initialTab={search.tab}
      machine={search.machine}
    />
  );
}
