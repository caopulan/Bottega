import {
  type PreviewError,
  type PreviewSessionSnapshot,
  ShowAiId,
  ShowAiLibraryError,
  type ShowAiOpenInput,
  type ShowAiPageTarget,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as ServerConfig from "./config.ts";
import * as PreviewManager from "./preview/Manager.ts";
import * as ProcessRunner from "./processRunner.ts";

const Binding = Schema.Struct({
  node: Schema.String,
  cli: Schema.String,
  home: Schema.optionalKey(Schema.String),
});
const Library = Schema.Struct({ ok: Schema.Literal(true), data: Schema.Array(Schema.Unknown) });
const Item = Schema.Struct({
  id: ShowAiId,
  name: Schema.optionalKey(Schema.String),
  title: Schema.optionalKey(Schema.String),
  archived: Schema.optional(Schema.Unknown),
});
const Launch = Schema.Struct({
  ok: Schema.Literal(true),
  data: Schema.Struct({
    title: Schema.optionalKey(Schema.String),
    previewTarget: Schema.Struct({
      kind: Schema.Literal("environment-port"),
      protocol: Schema.Literal("http"),
      port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })),
      path: Schema.String,
    }),
  }),
});
const Desktop = Schema.Struct({
  ok: Schema.Literal(true),
  data: Schema.Struct({ url: Schema.String }),
});
const decodeFailure = Schema.decodeOption(
  Schema.fromJsonString(
    Schema.Struct({
      error: Schema.Struct({ message: Schema.String }),
    }),
  ),
);
const decodeBinding = Schema.decodeEffect(Schema.fromJsonString(Binding));
const decodeLibrary = Schema.decodeEffect(Schema.fromJsonString(Library));
const decodeItem = Schema.decodeUnknownOption(Item);
const decodeLaunch = Schema.decodeEffect(Schema.fromJsonString(Launch));
const decodeDesktop = Schema.decodeEffect(Schema.fromJsonString(Desktop));
const validId = Schema.is(ShowAiId);
const error = (message: string) => new ShowAiLibraryError({ message });
const pageArgs = (page: ShowAiPageTarget) => [
  "--project",
  page.projectId,
  "--page",
  page.pageId,
  ...(page.blockId ? ["--block", page.blockId] : []),
];

export function showAiPopupTarget(rawUrl: string, origin: string): ShowAiPageTarget | null {
  const url = URL.parse(rawUrl);
  if (
    !url ||
    url.origin !== origin ||
    url.pathname !== "/" ||
    url.username ||
    url.password ||
    url.hash ||
    url.searchParams.get("t3Page") !== "1"
  )
    return null;
  const projectId = url.searchParams.get("project");
  const pageId = url.searchParams.get("page");
  const blockId = url.searchParams.get("blocks");
  return validId(projectId) && validId(pageId) && (blockId === null || validId(blockId))
    ? { projectId, pageId, ...(blockId ? { blockId } : {}) }
    : null;
}

export class ShowAiLibrary extends Context.Service<
  ShowAiLibrary,
  {
    readonly list: (
      projectId?: string,
    ) => Effect.Effect<{ items: ReadonlyArray<{ id: string; title: string }> }, ShowAiLibraryError>;
    readonly open: (
      input: ShowAiOpenInput,
    ) => Effect.Effect<PreviewSessionSnapshot, ShowAiLibraryError | PreviewError>;
    readonly openDesktop: (page: ShowAiPageTarget) => Effect.Effect<void, ShowAiLibraryError>;
  }
>()("t3/showAiLibrary") {}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const runner = yield* ProcessRunner.ProcessRunner;
  const previews = yield* PreviewManager.PreviewManager;
  const run = Effect.fn("ShowAiLibrary.run")(function* (args: string[]) {
    const binding = yield* fs.readFileString(path.join(config.stateDir, "showai-local.json")).pipe(
      Effect.flatMap(decodeBinding),
      Effect.mapError(() => error("Configure ShowAI on this environment first.")),
    );
    if (!path.isAbsolute(binding.node) || !path.isAbsolute(binding.cli))
      return yield* error("The ShowAI CLI binding is invalid.");
    const result = yield* runner
      .run({
        command: binding.node,
        args: [binding.cli, ...args, "--json"],
        env: binding.home ? { SHOWAI_HOME: binding.home } : undefined,
        timeout: "20 seconds",
        maxOutputBytes: 8 * 1024 * 1024,
      })
      .pipe(Effect.mapError(() => error("The ShowAI CLI could not run on this environment.")));
    if (result.code !== 0) {
      const failure = decodeFailure(result.stdout);
      const message = failure._tag === "Some" ? failure.value.error.message : "";
      if (args[0] === "workbench" && /unknown (command|option)|unrecognized/i.test(message))
        return yield* error(
          "Update the ShowAI CLI bound to this environment to open the workbench.",
        );
      return yield* error(
        message.slice(0, 512) ||
          "This environment's ShowAI CLI could not open the requested resource.",
      );
    }
    return result.stdout;
  });
  const list = Effect.fn("ShowAiLibrary.list")(function* (projectId?: string) {
    const raw = yield* run(
      projectId === undefined ? ["projects", "list"] : ["pages", "list", "--project", projectId],
    );
    const result = yield* decodeLibrary(raw).pipe(
      Effect.mapError(() => error("The ShowAI library could not be read.")),
    );
    return {
      items: result.data.flatMap((record) => {
        const item = decodeItem(record);
        if (item._tag === "None" || item.value.archived) return [];
        const title = projectId === undefined ? item.value.name : item.value.title;
        return title === undefined ? [] : [{ id: item.value.id, title }];
      }),
    };
  });
  const open = Effect.fn("ShowAiLibrary.open")(function* ({ threadId, page }: ShowAiOpenInput) {
    const raw = yield* run([
      "workbench",
      "url",
      "--surface",
      "t3-code",
      ...(page ? pageArgs(page) : []),
    ]);
    const { data } = yield* decodeLaunch(raw).pipe(
      Effect.mapError(() =>
        error("Update the ShowAI CLI on this environment to open the workbench."),
      ),
    );
    const { port, path: targetPath } = data.previewTarget;
    const origin = "http://localhost:" + port;
    const url = URL.parse(targetPath, origin);
    const target = url && showAiPopupTarget(url.href, origin);
    if (
      !url ||
      !targetPath.startsWith("/") ||
      url.origin !== origin ||
      url.pathname !== "/" ||
      url.username ||
      url.password ||
      url.hash ||
      (page
        ? !target ||
          target.projectId !== page.projectId ||
          target.pageId !== page.pageId ||
          target.blockId !== page.blockId
        : url.searchParams.get("t3Workbench") !== "1" || url.searchParams.has("page"))
    ) {
      return yield* error("ShowAI returned an invalid workbench destination.");
    }
    return yield* previews.open({
      threadId,
      runtime: "server",
      url: url.href,
      showAi: { origin, title: data.title ?? page?.pageId ?? "ShowAI", ...(page ? { page } : {}) },
    });
  });
  const openDesktop = Effect.fn("ShowAiLibrary.openDesktop")(function* (page: ShowAiPageTarget) {
    const raw = yield* run(["workbench", "open-desktop", ...pageArgs(page)]);
    yield* decodeDesktop(raw).pipe(
      Effect.mapError(() => error("The ShowAI desktop app could not open the page.")),
    );
  });
  return ShowAiLibrary.of({ list, open, openDesktop });
});

export const layer = Layer.effect(ShowAiLibrary, make).pipe(Layer.provide(ProcessRunner.layer));
