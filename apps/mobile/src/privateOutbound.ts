import { isPrivateRequestUrl } from "@t3tools/shared/privateNetwork";

const fetchPrivate = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
  return isPrivateRequestUrl(url)
    ? fetchPrivate(input, init)
    : Promise.reject(new Error("External network access is disabled"));
};

const NativeWebSocket = globalThis.WebSocket;
globalThis.WebSocket = class PrivateWebSocket extends NativeWebSocket {
  constructor(url: string | URL, protocols?: string | string[]) {
    if (!isPrivateRequestUrl(String(url))) throw new Error("External network access is disabled");
    super(url, protocols);
  }
};
