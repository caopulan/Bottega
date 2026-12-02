import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { readThreadProjection, runPromise, sendThreadMessage, test, WEB } from "./t3.ts";

test(
  "a project move keeps the thread and its files and uses the destination for the next turn",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const a = await t3.project("Source A", { "only-a.txt": "original files" });
    const b = await t3.project("Destination B", { "only-b.txt": "destination files" });
    const thread = await t3.thread({
      project: a,
      title: "Move this conversation",
      messages: ["Remember the original question"],
    });
    const sibling = await t3.thread({
      project: b,
      title: "Existing destination thread",
      messages: ["Start the destination thread"],
    });
    const origin = app.baseUrl ?? "";
    const before = await readThreadProjection(origin, thread.threadId);
    const destination = await readThreadProjection(origin, sibling.threadId);
    expect(before.thread.projectId).not.toBe(destination.thread.projectId);
    await t3.open(thread);
    await expect(screen.getByText("first fixture turn complete", { exact: false })).toBeVisible();

    await browser.keyboard.press("ControlOrMeta+k");
    await screen
      .getByPlaceholder("Search commands, projects, and threads...")
      .fill("Move to project");
    await screen.getByRole("option", /Move to project/).tap();
    const dialog = screen.getByRole("dialog", "Move thread to project");
    await dialog.getByText("Destination B", { exact: true }).tap();
    await app.screenshot("move-to-another-project");
    await dialog.getByRole("button", "Move thread", { exact: true }).tap();
    await expect(screen.getByText("Thread workspace updated", { exact: true })).toBeVisible();
    const moved = await readThreadProjection(origin, thread.threadId);
    expect(moved.thread.projectId).toBe(destination.thread.projectId);
    expect(moved.thread.id).toBe(before.thread.id);
    expect(moved.runs.map((run) => run.id)).toEqual(before.runs.map((run) => run.id));

    await t3.open(thread);
    await expect(screen.getByText("first fixture turn complete", { exact: false })).toBeVisible();
    await browser.keyboard.press("ControlOrMeta+p");
    const search = screen.getByPlaceholder("Search files…");
    await search.fill("only-b.txt");
    await expect(search).toHaveAttribute("aria-busy", "false");
    await screen.getByRole("option", /only-b\.txt/).tap();
    await expect(screen.getByText("destination files", { exact: true })).toBeVisible();
    const next = await sendThreadMessage(thread.threadId, "Continue the conversation in B");
    expect(next.exitCode).toBe(0);
    const final = await readThreadProjection(origin, thread.threadId);
    expect(final.thread.projectId).toBe(destination.thread.projectId);
    expect(final.runs).toHaveLength(before.runs.length + 1);
    await runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        expect(yield* fs.readFileString(path.join(a, "only-a.txt"))).toBe("original files");
        expect(yield* fs.exists(path.join(b, "only-a.txt"))).toBe(false);
      }),
    );
  },
);
