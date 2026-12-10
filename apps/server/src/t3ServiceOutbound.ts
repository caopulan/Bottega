// @effect-diagnostics globalFetch:off -- Install the fetch guard before the application runtime starts.
import * as NodeNet from "node:net";
import { isT3ServiceHost, isT3ServiceUrl } from "@renaissancemind/shared/t3ServiceUrls";

process.env.BOTTEGA_OTEL_SDK_DISABLED = "true";
process.env.BOTTEGA_TELEMETRY_ENABLED = "false";

const blockedConnection = () =>
  Object.assign(new Error("Connections to upstream services are disabled"), {
    code: "ERR_T3_SERVICE_NETWORK",
  });

const fetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = typeof input === "string" || input instanceof URL ? input : input.url;
  return isT3ServiceUrl(url) ? Promise.reject(blockedConnection()) : fetch(input, init);
};

const connect = NodeNet.Socket.prototype.connect;

NodeNet.Socket.prototype.connect = function (
  this: NodeNet.Socket,
  ...args: unknown[]
): NodeNet.Socket {
  const normalized: readonly unknown[] = Array.isArray(args[0]) ? args[0] : args;
  const options =
    typeof normalized[0] === "object" && normalized[0] !== null
      ? (normalized[0] as { readonly host?: string; readonly path?: string })
      : undefined;
  const host =
    options?.host ??
    (typeof normalized[0] === "number" && typeof normalized[1] === "string"
      ? normalized[1]
      : undefined);
  if (!options?.path && host && isT3ServiceHost(host)) {
    queueMicrotask(() => this.destroy(blockedConnection()));
    return this;
  }
  return Reflect.apply(connect, this, args) as NodeNet.Socket;
};
