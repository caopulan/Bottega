import {
  OpenClawError,
  OpenClawPanelArgs,
  type OpenClawPanelHello,
  type OpenClawPanelPage,
  type OpenClawPanelUpdate,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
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
function loadLocale(language: string) {
  const loader = Object.entries(locales).find(([locale]) => locale === language)?.[1];
  return loader ? loader().then((file) => file.default) : Promise.resolve({});
}

const Incoming = Schema.Union([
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
  | { kind: "reply"; id: number; error: string }
  | Extract<Update, { kind: "event" }>;
interface PanelOptions {
  init: {
    page: OpenClawPanelPage;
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
}

export async function receivePanelMessage(value: unknown, options: PanelOptions) {
  const parsed = decode(value);
  if (Option.isNone(parsed)) {
    // A version mismatch must settle the page's request instead of leaving its spinner running.
    if (
      typeof value === "object" &&
      value &&
      "kind" in value &&
      value.kind === "request" &&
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
        translations: await loadLocale(options.init.language),
      });
      break;
    case "request":
      await options.request({ method: message.method, params: message.params }).then(
        (result) => options.send({ kind: "reply", id: message.id, value: result }),
        (cause: unknown) => options.send({ kind: "reply", id: message.id, error: String(cause) }),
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
