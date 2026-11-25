import { Socket } from "node:net";
import { isPrivateHost } from "@t3tools/shared/privateNetwork";

process.env.T3CODE_OTEL_SDK_DISABLED = "true";
process.env.T3CODE_TELEMETRY_ENABLED = "false";

const connect = Socket.prototype.connect;

Socket.prototype.connect = function (this: Socket, ...args: unknown[]): Socket {
  const normalized: readonly unknown[] = Array.isArray(args[0]) ? args[0] : args;
  const options =
    typeof normalized[0] === "object" && normalized[0] !== null
      ? (normalized[0] as { readonly host?: string; readonly path?: string })
      : undefined;
  const host =
    options?.host ??
    (typeof normalized[0] === "number" && typeof normalized[1] === "string"
      ? normalized[1]
      : "localhost");
  if (!options?.path && !isPrivateHost(host)) {
    queueMicrotask(() =>
      this.destroy(
        Object.assign(new Error("External network access is disabled"), {
          code: "ERR_T3_PRIVATE_NETWORK",
        }),
      ),
    );
    return this;
  }
  return Reflect.apply(connect, this, args) as Socket;
};
