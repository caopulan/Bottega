import {
  OrchestratorMcpFailure,
  RemoteSurfaceActResult,
  RemoteSurfaceError,
  RemoteSurfaceToolActInput,
  RemoteSurfaceToolCloseInput,
  RemoteSurfaceToolInspectInput,
  RemoteSurfaceToolInspectResult,
  RemoteSurfaceToolListInput,
  RemoteSurfaceToolListResult,
  RemoteSurfaceToolOpenInput,
  RemoteSurfaceToolOpenResult,
} from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as SurfaceService from "../../../surfaces/SurfaceService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const dependencies = [
  McpInvocationContext.McpInvocationContext,
  ThreadManagementService.ThreadManagementService,
  SurfaceService.SurfaceService,
];

export const SurfaceToolFailure = Schema.Union([RemoteSurfaceError, OrchestratorMcpFailure]);

const RemoteAppListTool = Tool.make("remote_app_list", {
  description:
    "List apps and displays on this machine or a linked machine, plus open remote surfaces in this thread.",
  parameters: RemoteSurfaceToolListInput,
  success: RemoteSurfaceToolListResult,
  failure: SurfaceToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "List remote apps and screens")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const RemoteAppOpenTool = Tool.make("remote_app_open", {
  description:
    "Open and stream an app, window, or display from this machine or a linked machine into the user's workspace (`panel` beside chat or pop-out `window`).",
  parameters: RemoteSurfaceToolOpenInput,
  success: RemoteSurfaceToolOpenResult,
  failure: SurfaceToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "Open remote app or screen")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const RemoteAppInspectTool = Tool.make("remote_app_inspect", {
  description:
    "Capture a PNG screenshot and `@eN` accessibility tree of an open remote app or screen surface.",
  parameters: RemoteSurfaceToolInspectInput,
  success: RemoteSurfaceToolInspectResult,
  failure: SurfaceToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "Inspect remote app or screen")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const RemoteAppActTool = Tool.make("remote_app_act", {
  description:
    "Perform an `@eN` action (`press`, `focus`) or input (`click`, `scroll`, `type`, `key`) on an open remote surface when host policy permits agent control.",
  parameters: RemoteSurfaceToolActInput,
  success: RemoteSurfaceActResult,
  failure: SurfaceToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "Interact with remote app or screen")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const RemoteAppCloseTool = Tool.make("remote_app_close", {
  description:
    "Close an open remote app or screen surface in this thread without quitting the remote app.",
  parameters: RemoteSurfaceToolCloseInput,
  success: Schema.Record(Schema.String, Schema.Never),
  failure: SurfaceToolFailure,
  dependencies,
})
  .annotate(Tool.Title, "Close remote app or screen")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const SurfaceStandardToolkit = Toolkit.make(
  RemoteAppListTool,
  RemoteAppOpenTool,
  RemoteAppActTool,
  RemoteAppCloseTool,
);

export const SurfaceInspectToolkit = Toolkit.make(RemoteAppInspectTool);

export const SurfaceToolkit = Toolkit.make(
  RemoteAppListTool,
  RemoteAppOpenTool,
  RemoteAppInspectTool,
  RemoteAppActTool,
  RemoteAppCloseTool,
);
