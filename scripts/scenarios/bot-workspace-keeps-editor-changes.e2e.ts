/// <reference lib="dom" />
import { WS_METHODS } from "@renaissancemind/contracts";
import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

test(
  "an external edit to SOUL.md remains current in the bot's Files view",
  WEB,
  async ({ t3, screen, app, browser }) => {
    await t3.project("workspace-project");
    await t3.open("/bots?view=create");
    await screen.getByRole("textbox", "Name", { exact: true }).fill("Workspace proof");
    await screen
      .getByRole("textbox", "Responsibilities", { exact: true })
      .fill("Keep the installation guide current.");
    await screen.getByRole("button", "Create bot", { exact: true }).tap();
    await screen.getByRole("button", "Files", { exact: true }).tap();
    const soul = screen.getByRole("button", "SOUL.md", { exact: true });
    await soul.waitFor();
    const { root, botId } = await browser.evaluate(() => ({
      root: document.querySelector("main code")?.textContent ?? null,
      botId: new URL(location.href).searchParams.get("bot"),
    }));
    if (!root || !botId) throw new Error("The Files view must identify its bot and folder.");
    try {
      await soul.tap();
      const field = screen.getByRole("textbox", "File contents");
      await expect(field).toHaveValue("Keep the installation guide current.");
      await field.fill("Unsaved UI draft");
      await runPromise(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem,
            path = yield* Path.Path;
          expect(path.dirname(root)).toBe(yield* fs.realPath(path.join(T3_HOME, "bots")));
          yield* fs.writeFileString(path.join(root, "SOUL.md"), "Instructions edited on the host.");
        }),
      );
      const reload = screen.getByRole("button", "Reload current version", { exact: true });
      await expect(reload).toBeVisible();
      await expect(field).toHaveValue("Unsaved UI draft");
      await expect(screen.getByRole("button", "Save", { exact: true })).toBeDisabled();
      await reload.tap();
      await expect(field).toHaveValue("Instructions edited on the host.");
      await app.screenshot("bot-workspace-after-external-save");
    } finally {
      await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const client = yield* rpcClient(T3_HOME, app.baseUrl!);
            const profile = Option.getOrThrow(
              yield* Stream.runHead(client[WS_METHODS.botsProfile]({ botId })),
            );
            const archived = yield* client[WS_METHODS.botsSave]({
              ...profile,
              botId,
              expectedRevision: profile.revision,
              lifecycle: "archived",
            });
            yield* client[WS_METHODS.botsRemove]({
              botId,
              expectedRevision: archived.revision,
              confirmName: profile.name,
              removeThreads: false,
            });
            expect(profile.homeThreadId).toBeNull();
          }),
        ),
      );
    }
  },
);
