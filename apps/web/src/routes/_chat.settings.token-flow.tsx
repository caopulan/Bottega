import { createFileRoute } from "@tanstack/react-router";
import { TokenFlowSettings } from "../components/settings/TokenFlowSettings";

export const Route = createFileRoute("/_chat/settings/token-flow")({
  component: TokenFlowSettings,
});
