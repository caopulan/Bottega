import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { readThreadProjection, runPromise, sendThreadMessage, test, WEB } from "./t3.ts";

test(
  "repairing a missing project folder also restores work for its other rooted threads",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const oldRoot = await t3.project("Shared work folder", {
      "repair-proof.txt": "contents after moving the project folder",
    });
    const newRoot = oldRoot + "-relocated";
    const first = await t3.thread({
      project: oldRoot,
      title: "Repairing thread",
      messages: ["First thread"],
    });
    const second = await t3.thread({
      project: oldRoot,
      title: "Sibling thread",
      messages: ["Second thread"],
    });
    const origin = app.baseUrl ?? "";
    const original = await readThreadProjection(origin, first.threadId);
    await runPromise(Effect.flatMap(FileSystem.FileSystem, (fs) => fs.rename(oldRoot, newRoot)));
    await sendThreadMessage(first.threadId, "Try the missing directory", 1);
    await t3.open(first);
    await expect(screen.getByText("Workspace folder missing", { exact: true })).toBeVisible();
    await screen.getByRole("button", "Change project folder", { exact: true }).tap();
    await expect(
      screen.getByText("This changes the folder for all threads that use the project folder.", {
        exact: true,
      }),
    ).toBeVisible();
    await screen.getByRole("combobox").fill(newRoot);
    await app.screenshot("change-shared-project-folder");
    await screen.getByRole("button", /^Use folder/).tap();
    await expect(screen.getByText("Project folder updated", { exact: true })).toBeVisible();

    expect((await readThreadProjection(origin, first.threadId)).thread.projectId).toBe(
      original.thread.projectId,
    );
    expect((await readThreadProjection(origin, second.threadId)).thread.projectId).toBe(
      original.thread.projectId,
    );
    const followUp = await sendThreadMessage(second.threadId, "Continue in the repaired directory");
    expect(followUp.exitCode).toBe(0);
    await t3.open(second);
    await expect(screen.getByRole("button", "Thread actions for Sibling thread")).toBeVisible();
    await browser.keyboard.press("ControlOrMeta+p");
    const search = screen.getByPlaceholder("Search files…");
    await search.fill("repair-proof.txt");
    await expect(search).toHaveAttribute("aria-busy", "false");
    await screen.getByRole("option", /repair-proof\.txt/).tap();
    await expect(
      screen.getByText("contents after moving the project folder", { exact: true }),
    ).toBeVisible();
  },
);
