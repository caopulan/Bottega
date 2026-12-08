import { isT3ServiceUrl } from "@renaissancemind/shared/t3ServiceUrls";

const fetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
  return isT3ServiceUrl(url)
    ? Promise.reject(new Error("Bottega service connections are disabled"))
    : fetch(input, init);
};

const NativeWebSocket = globalThis.WebSocket;
globalThis.WebSocket = class T3ServiceFilteredWebSocket extends NativeWebSocket {
  constructor(url: string | URL, protocols?: string | string[]) {
    if (isT3ServiceUrl(String(url))) throw new Error("Bottega service connections are disabled");
    super(url, protocols);
  }
};
