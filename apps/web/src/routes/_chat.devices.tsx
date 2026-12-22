import { createFileRoute } from "@tanstack/react-router";
import { DeviceManager } from "../components/machines/DeviceManager";

export const Route = createFileRoute("/_chat/devices")({
  validateSearch: (search: Record<string, unknown>) =>
    typeof search.focus === "string" ? { focus: search.focus } : {},
  component: DeviceRoute,
});
function DeviceRoute() {
  const search = Route.useSearch();
  return <DeviceManager focus={search.focus} />;
}
