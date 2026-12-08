import { resolveProjectSettings } from "@renaissancemind/shared/projectSettings";
import { isAttachmentOnlyBootstrapPrompt } from "@renaissancemind/shared/composerContextReferences";
import type { ChatAttachment, ProjectId } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as NodeOS from "node:os";

import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";

export interface BotTitleMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
}

export function formatBotTitleContext(messages: readonly BotTitleMessage[]): string {
  const parts: string[] = [];
  let remaining = 4_000;
  for (const entry of messages) {
    const trimmed = entry.text.trim();
    if (!trimmed) continue;
    const prefix = entry.role === "user" ? "User: " : "Assistant: ";
    const line = `${prefix}${trimmed.slice(0, 1_200)}`;
    if (line.length > remaining && parts.length > 0) break;
    parts.push(line.slice(0, remaining));
    remaining -= Math.min(remaining, line.length + 2);
    if (remaining <= 0) break;
  }
  return parts.join("\n\n");
}

export const makeBotTitleGenerator = Effect.gen(function* () {
  const textGeneration = yield* Effect.serviceOption(TextGeneration.TextGeneration);
  const serverSettings = yield* Effect.serviceOption(ServerSettings.ServerSettingsService);
  const projects = yield* Effect.serviceOption(ProjectStore.ProjectStoreV2);
  const fileSystem = yield* Effect.serviceOption(FileSystem.FileSystem);

  const generate = Effect.fn("BotTitleGenerator.generate")(function* (input: {
    readonly message: string;
    readonly attachments?: ReadonlyArray<ChatAttachment>;
    readonly projectId?: ProjectId | null;
    readonly previousTitle?: string;
    readonly retry?: boolean;
  }) {
    if (Option.isNone(textGeneration) || Option.isNone(serverSettings)) return null;
    const cleaned = isAttachmentOnlyBootstrapPrompt(input.message) ? "" : input.message.trim();
    const attachments = input.attachments ?? [];
    if (!cleaned && attachments.length === 0) return null;

    const project =
      input.projectId && Option.isSome(projects)
        ? Option.getOrUndefined(
            yield* projects.value
              .get(input.projectId)
              .pipe(Effect.orElseSucceed(() => Option.none())),
          )
        : undefined;
    const rawSettings = yield* serverSettings.value.getSettings;
    const settings = project
      ? resolveProjectSettings(rawSettings, project.projectId).settings
      : rawSettings;

    let cwd = NodeOS.tmpdir();
    if (project?.workspaceRoot) {
      const exists = Option.isSome(fileSystem)
        ? yield* fileSystem.value
            .exists(project.workspaceRoot)
            .pipe(Effect.orElseSucceed(() => false))
        : true;
      if (exists) cwd = project.workspaceRoot;
    }

    const run = textGeneration.value.generateThreadTitle({
      cwd,
      message: cleaned,
      ...(project ? { projectTitle: project.title, projectId: project.projectId } : {}),
      ...(attachments.length ? { attachments } : {}),
      ...(input.previousTitle ? { previousTitle: input.previousTitle } : {}),
      instructions: settings.threadTitleInstructions,
      modelSelection: settings.textGenerationModelSelection,
    });

    const result = yield* input.retry
      ? run.pipe(Effect.retry({ times: 2, schedule: Schedule.exponential("2 seconds") }))
      : run;
    const title = result.title.trim().slice(0, 200);
    if (!title || title === "New thread") return null;
    if (input.previousTitle && title === input.previousTitle.trim()) return null;
    return title;
  });

  return {
    available: Option.isSome(textGeneration) && Option.isSome(serverSettings),
    generate,
  };
});
