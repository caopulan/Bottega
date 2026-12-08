import {
  OpenClawError,
  OpenClawPanelArgs,
  type OpenClawPanelHello,
  type OpenClawPanelPage,
  type OpenClawPanelUpdate,
} from "@renaissancemind/contracts";
import * as Option from "effect/Option";
import * as Base64 from "effect/encoding/Base64";
import * as Schema from "effect/Schema";

type Update = typeof OpenClawPanelUpdate.Type;
export type OpenClawPanelView = {
  hello: typeof OpenClawPanelHello.Type;
  event: Extract<Update, { kind: "event" }> | null;
  generation: number;
};

export function reduceOpenClawPanel(
  state: OpenClawPanelView | null,
  update: Update,
): OpenClawPanelView | null {
  if (update.kind === "connected")
    return { hello: update.hello, event: null, generation: (state?.generation ?? 0) + 1 };
  return state && { ...state, event: update };
}

const locales = {
  zh: () => import("./vendor/zh-CN.json"),
  ja: () => import("./vendor/ja-JP.json"),
  de: () => import("./vendor/de.json"),
  es: () => import("./vendor/es.json"),
  fr: () => import("./vendor/fr.json"),
  ko: () => import("./vendor/ko.json"),
  ru: () => import("./vendor/ru.json"),
  sv: () => import("./vendor/sv.json"),
  "pt-BR": () => import("./vendor/pt-BR.json"),
};
const fileLocales = {
  zh: () => import("./vendor/files-zh-CN.json"),
  ja: () => import("./vendor/files-ja-JP.json"),
  de: () => import("./vendor/files-de.json"),
  es: () => import("./vendor/files-es.json"),
  fr: () => import("./vendor/files-fr.json"),
  ko: () => import("./vendor/files-ko.json"),
  ru: () => import("./vendor/files-ru.json"),
  sv: () => import("./vendor/files-sv.json"),
  "pt-BR": () => import("./vendor/files-pt-BR.json"),
};
function loadLocale(language: string, files: boolean) {
  const sources: Record<string, () => Promise<{ default: object }>> = files ? fileLocales : locales;
  const loader = Object.entries(sources).find(([locale]) => locale === language)?.[1];
  return loader ? loader().then((file) => file.default) : Promise.resolve({});
}

const isOpenClawError = Schema.is(OpenClawError);
const assetPath = Schema.String.check(Schema.isPattern(/^\/api\/assets\/[\w-]+\.[\w-]+\/[^/?#]+$/));
const Incoming = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("fileSave"),
    id: Schema.Int,
    path: assetPath,
    filename: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literal("filePreview"), id: Schema.Int, path: assetPath }),
  Schema.Struct({ kind: Schema.Literal("ready") }),
  Schema.Struct({ kind: Schema.Literal("request"), id: Schema.Int, ...OpenClawPanelArgs.fields }),
  Schema.Struct({
    kind: Schema.Literal("conversation"),
    sessionKey: Schema.String,
    agentId: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literal("error"), detail: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("external"), url: Schema.String }),
]);
const decode = Schema.decodeUnknownOption(Incoming);
export type PanelMessage =
  | ({ kind: "init"; translations: object } & PanelOptions["init"])
  | { kind: "present"; page: OpenClawPanelPage; dark: boolean; sessionKey: string }
  | { kind: "reply"; id: number; value: Schema.Json }
  | { kind: "reply"; id: number; error: string; fileDetails?: OpenClawError["fileDetails"] }
  | Extract<Update, { kind: "event" }>;
interface PanelOptions {
  init: {
    page: OpenClawPanelPage;
    fileDraftScope?: string;
    agentId: string;
    sessionKey: string;
    language: string;
    dark: boolean;
    platform: "macos" | "android" | "ios";
    hello: typeof OpenClawPanelHello.Type;
  };
  send: (message: PanelMessage) => void;
  request: (args: typeof OpenClawPanelArgs.Type) => Promise<Schema.Json>;
  openSession: (key: string, agentId: string) => void;
  openExternal: (url: string) => void;
  onError: (message: string) => void;
  fileTransfer?: {
    base: string;
    fetch: typeof fetch;
    save: (url: string, filename: string) => Promise<void>;
    signal: AbortSignal;
  };
}

async function readFilePreview(response: Response) {
  const maxBytes = 16 * 1024 * 1024;
  if (!response.ok) throw new Error("File download failed (" + response.status + ")");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("File download unavailable");
  const chunks = [];
  let size = 0;
  try {
    while (size <= maxBytes) {
      const { done, value } = await reader.read();
      if (done) {
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return {
          bytes: Base64.encode(bytes),
          mimeType: response.headers.get("content-type") ?? "application/octet-stream",
        };
      }
      size += value.byteLength;
      chunks.push(value);
    }
    await reader.cancel();
    throw new Error("File exceeds the preview size limit");
  } finally {
    reader.releaseLock();
  }
}

export async function receivePanelMessage(value: unknown, options: PanelOptions) {
  const parsed = decode(value);
  if (Option.isNone(parsed)) {
    // A version mismatch must settle the page's request instead of leaving its spinner running.
    if (
      typeof value === "object" &&
      value &&
      "kind" in value &&
      (value.kind === "request" || value.kind === "filePreview" || value.kind === "fileSave") &&
      "id" in value &&
      typeof value.id === "number"
    )
      options.send({
        kind: "reply",
        id: value.id,
        error: new OpenClawError({ reason: "unsupported" }).message,
      });
    return;
  }
  const message = parsed.value;
  switch (message.kind) {
    case "ready":
      options.send({
        ...options.init,
        kind: "init",
        translations: await loadLocale(options.init.language, options.init.page === "files"),
      });
      break;
    case "fileSave":
    case "filePreview": {
      const transfer = options.fileTransfer;
      if (options.init.page !== "files" || !transfer) {
        options.send({
          kind: "reply",
          id: message.id,
          error: new OpenClawError({ reason: "unavailable" }).message,
        });
        break;
      }
      const url = new URL(message.path, transfer.base).href;
      const operation =
        message.kind === "fileSave"
          ? transfer.save(url, message.filename).then(() => null)
          : transfer
              .fetch(url, { credentials: "omit", redirect: "error", signal: transfer.signal })
              .then(readFilePreview);
      await operation.then(
        (result) => options.send({ kind: "reply", id: message.id, value: result }),
        (cause: unknown) => options.send({ kind: "reply", id: message.id, error: String(cause) }),
      );
      break;
    }
    case "request":
      await options.request({ method: message.method, params: message.params }).then(
        (result) => options.send({ kind: "reply", id: message.id, value: result }),
        (cause: unknown) =>
          options.send({
            kind: "reply",
            id: message.id,
            error: String(cause),
            ...(isOpenClawError(cause) && cause.fileDetails
              ? { fileDetails: cause.fileDetails }
              : {}),
          }),
      );
      break;
    case "external": {
      const url = URL.parse(message.url);
      if (
        url &&
        (url.protocol === "https:" || url.protocol === "http:") &&
        !url.username &&
        !url.password
      )
        options.openExternal(url.href);
      break;
    }
    case "conversation":
      options.openSession(message.sessionKey, message.agentId);
      break;
    case "error":
      options.onError(message.detail);
      break;
  }
}
