import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Layer from "effect/Layer";
import * as ServerConfig from "../config.ts";

export const layer = ServerConfig.layerTest(process.cwd(), { prefix: "t3-bot-workspace-" }).pipe(
  Layer.provide(NodeServices.layer),
);
