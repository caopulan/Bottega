import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { readThreadProjection, runPromise, sendThreadMessage, test, WEB } from "./t3.ts";

test(
  "checking a restored folder re-enables sending in the original project",
  WEB,
  async ({ t3, app, screen }) => {
    const root = await t3.project("Keep my project", {
      "original-only.txt": "still in the project",
    });
    const parked = root + "-parked";
    const thread = await t3.thread({
      project: root,
      title: "Recover this thread",
      messages: ["Start here"],
    });
    const origin = app.baseUrl ?? "";
    const previous = (await readThreadProjection(origin, thread.threadId)).thread.projectId;
    const rename = (from: string, to: string) =>
      runPromise(Effect.flatMap(FileSystem.FileSystem, (fs) => fs.rename(from, to)));
    const warning = screen.getByText("Workspace folder missing", { exact: true });

    await rename(root, parked);
    try {
      await sendThreadMessage(thread.threadId, "Find the old directory", 1);
      await t3.open(thread);
      await expect(warning).toBeVisible();
      await expect(
        screen.getByRole("button", "Continue without project", { exact: true }),
      ).not.toBeVisible();
      await rename(parked, root);
      await screen.getByRole("button", "Check again", { exact: true }).tap();
      await expect(warning).not.toBeVisible();
      await sendThreadMessage(thread.threadId, "Use the original directory again");
      expect((await readThreadProjection(origin, thread.threadId)).thread.projectId).toBe(previous);
    } finally {
      await runPromise(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          if (yield* fs.exists(parked)) yield* fs.rename(parked, root);
        }),
      );
    }
  },
);
