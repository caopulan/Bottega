import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { BOTTEGA_HOME } from "../e2e.config.ts";
import { SECOND_HOME, startSecondServer } from "./second-server.ts";
import { run } from "./shell.ts";
import { makeState, rpcClient, runPromise, test, WEB } from "./t3.ts";

const decodePairing = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ credential: Schema.String })),
);

const repository = {
  ".gitignore": "local-only.txt\n",
  "tracked.txt": "original\n",
  "remove-me.txt": "obsolete\n",
  ".git/config": '[remote "origin"]\nurl = https://example.com/team/repo.git\n',
};

test("A move can choose between projects on a linked machine", WEB, async ({ t3, app, screen }) => {
  const source = await t3.project("Source checkout", repository);
  const origin = app.baseUrl ?? "";
  const server = startSecondServer(origin);
  try {
    const { host } = await server.ready;
    const remote = makeState(SECOND_HOME);
    await remote.state.project("First checkout", repository);
    const second = await remote.state.project("Second checkout", repository);
    const sourceCommit = await runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* run("git", ["fetch", "-u", source, "+main:main"], { cwd: second });
        yield* run("git", ["switch", "-c", "feature/continued-work"], { cwd: source });
        yield* fs.writeFileString(path.join(source, "tracked.txt"), "committed on the laptop\n");
        yield* run("git", ["add", "tracked.txt"], { cwd: source });
        yield* run(
          "git",
          [
            "-c",
            "user.name=Scenario",
            "-c",
            "user.email=scenario@example.com",
            "commit",
            "-m",
            "Unpushed laptop work",
          ],
          { cwd: source },
        );
        const commit = yield* run("git", ["rev-parse", "HEAD"], { cwd: source });
        yield* fs.writeFileString(path.join(source, "tracked.txt"), "latest unsaved-to-Git edit\n");
        yield* fs.remove(path.join(source, "remove-me.txt"));
        yield* fs.writeFileString(path.join(source, "new-notes.md"), "new file from the laptop\n");
        yield* fs.writeFileString(path.join(source, "local-only.txt"), "ignored fixture\n");
        const primary = yield* rpcClient(BOTTEGA_HOME, origin);
        const destination = yield* rpcClient(SECOND_HOME, host);
        for (const client of [primary, destination]) {
          yield* client["server.updateSettings"]({ patch: { linkedEnvironmentsEnabled: true } });
        }
        const pairing = yield* remote.cli(["auth", "pairing", "create", "--json"]);
        const { credential } = yield* decodePairing(pairing.stdout);
        yield* primary["peerLinks.link"]({
          url: host,
          pairingCode: credential,
          access: "full-access",
        });
        return commit.stdout.trim();
      }).pipe(Effect.scoped),
    );

    const thread = await t3.thread({
      project: source,
      title: "Ready to move",
      messages: ["Keep the laptop findings when moving this task."],
    });
    await t3.open(thread);
    await screen.getByRole("button", "Thread actions for Ready to move").tap();
    await screen.getByRole("menuitem", "Continue on another machine…").tap();
    await screen.getByText(/Several projects there have this repository/).waitFor();
    await app.screenshot("move-destination-project");
    await expect(screen.getByRole("combobox", "Choose a project")).toBeVisible();
    await screen.getByRole("combobox", "Choose a project").tap();
    await expect(screen.getByRole("option", /^First checkout/)).toBeVisible();
    await screen.getByRole("option", /^Second checkout/).tap();
    await screen.getByRole("button", /^Move to /).tap();
    await screen.getByText("Thread moved", { exact: true }).waitFor();
    await expect(screen.getByRole("button", "New thread in Second checkout")).toBeVisible();
    await runPromise(
      Effect.gen(function* () {
        const primary = yield* rpcClient(BOTTEGA_HOME, origin);
        const sourceItem = yield* primary["orchestration.subscribeShell"]({}).pipe(Stream.runHead);
        if (sourceItem._tag !== "Some" || sourceItem.value.kind !== "snapshot")
          throw Error("No source snapshot");
        const original = sourceItem.value.snapshot.threads.find(
          ({ title }) => title === "Ready to move",
        );
        expect(original?.handoff?.state).toBe("departed");
        const destination = yield* rpcClient(SECOND_HOME, host);
        const item = yield* destination["orchestration.subscribeShell"]({}).pipe(Stream.runHead);
        if (item._tag !== "Some" || item.value.kind !== "snapshot") throw Error("No snapshot");
        const { projects, threads } = item.value.snapshot;
        const moved = threads.find(({ title }) => title === "Ready to move");
        if (!moved) throw Error("The destination thread is missing");
        expect(projects.find(({ id }) => id === moved.projectId)?.workspaceRoot).toBe(second);
        const received = yield* destination["orchestration.getThreadProjection"]({
          threadId: moved.id,
        });
        const checkout = received.thread.worktreePath;
        if (!checkout) throw Error("The transferred thread has no worktree");
        expect(received.messages.map((message) => message.text)).toContain(
          "Keep the laptop findings when moving this task.",
        );
        expect(
          received.messages.some(
            (message) =>
              message.role === "user" && message.text.includes("Continue where it left off."),
          ),
        ).toBe(true);
        expect(received.thread.branch).toBe("feature/continued-work");
        const head = yield* run("git", ["rev-parse", "HEAD"], { cwd: checkout });
        expect(head.stdout.trim()).toBe(sourceCommit);
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        expect(yield* fs.readFileString(path.join(checkout, "tracked.txt"))).toBe(
          "latest unsaved-to-Git edit\n",
        );
        expect(yield* fs.readFileString(path.join(checkout, "new-notes.md"))).toBe(
          "new file from the laptop\n",
        );
        expect(yield* fs.exists(path.join(checkout, "remove-me.txt"))).toBe(false);
        expect(yield* fs.exists(path.join(checkout, "local-only.txt"))).toBe(false);
        expect(yield* fs.exists(path.join(source, "local-only.txt"))).toBe(true);
      }).pipe(Effect.scoped),
    );
  } finally {
    await server.stop();
  }
});
