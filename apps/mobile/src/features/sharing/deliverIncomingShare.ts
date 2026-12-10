import {
  collaborationRoomDraft,
  editCollaborationRoomDraft,
} from "@renaissancemind/client-runtime/collaboration";
import { openClawChatDraft } from "@renaissancemind/client-runtime/openClawChat";
import {
  EnvironmentId,
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  type ThreadId,
} from "@renaissancemind/contracts";
import { StackActions } from "@react-navigation/native";
import { msg } from "gt-react-native";

import * as Dialog from "../../components/ui/Dialog";
import { m } from "../../i18n/messages";
import type { DraftComposerAttachment } from "../../lib/composerImages";
import { rootNavigationRef } from "../../lib/rootNavigation";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { uuidv4 } from "../../lib/uuid";
import { appAtomRegistry } from "../../state/atom-registry";
import { serverEnvironment } from "../../state/server";
import {
  getComposerDraftSnapshot,
  mergeComposerDraftContent,
  scheduleUnusedComposerAttachmentCleanup,
} from "../../state/use-composer-drafts";
import { enqueueOpenClawAttachmentUpload } from "../bots/openclaw/openClawAttachmentUpload";
import { selectWorkspaceDetail } from "../layout/workspace/workspace-detail-selection";
import {
  selectIncomingShareAttachmentsForServer,
  type IncomingShareDraft,
} from "./incoming-share-model";
import { mergeShareDraftText, type ShareDestinationChoice } from "./share-destination-model";
import {
  donateCollaborationRoomShareSuggestion,
  donateOpenClawBotShareSuggestion,
} from "./share-suggestions";

export interface DeliverIncomingShareDependencies {
  readonly consumeShare: (shareId: string) => Promise<void>;
  readonly onWarnings?: (warnings: ReadonlyArray<string>) => void;
}

function reportSkippedLimit(warnings: string[], skippedCount: number): void {
  if (skippedCount <= 0) return;
  warnings.push(
    m(
      msg(
        "{count, plural, one {{count} shared file was skipped because this draft reached the attachment limit.} other {{count} shared files were skipped because this draft reached the attachment limit.}}",
        { count: skippedCount },
      ),
    ),
  );
}

function showWarnings(
  warnings: ReadonlyArray<string>,
  onWarnings?: (warnings: ReadonlyArray<string>) => void,
): void {
  if (warnings.length === 0) return;
  if (onWarnings) {
    onWarnings(warnings);
    return;
  }
  Dialog.alert(m(msg("Some shared content was skipped")), warnings.join("\n"));
}

async function queueOpenClawAttachments(
  env: EnvironmentId,
  draftKey: string,
  attachments: ReadonlyArray<DraftComposerAttachment>,
): Promise<{
  readonly skipped: ReadonlyArray<DraftComposerAttachment>;
  readonly warnings: ReadonlyArray<string>;
}> {
  const skipped: DraftComposerAttachment[] = [];
  const warnings: string[] = [];
  const uploads: Array<Promise<void>> = [];

  for (const attachment of attachments) {
    let limitReached = false;
    const uploadPromise = enqueueOpenClawAttachmentUpload({
      env,
      draftKey,
      draft: attachment,
      onLimitReached: () => {
        limitReached = true;
      },
      sizeError: m(msg("Unsupported attachment size")),
      uploadError: m(msg("Upload failed")),
    }).then((result) => {
      if (result.status === "skipped-limit" || limitReached) {
        skipped.push(attachment);
      }
    });
    // Check capacity synchronously by awaiting only when we might exceed the cap.
    if (uploads.length >= PROVIDER_SEND_TURN_MAX_ATTACHMENTS) {
      await uploadPromise;
    } else {
      uploads.push(uploadPromise);
    }
  }

  // Wait for immediate capacity checks without blocking navigation on slow network uploads.
  void Promise.all(uploads).then(() => {
    if (skipped.length > 0) {
      scheduleUnusedComposerAttachmentCleanup(skipped);
    }
  });

  if (skipped.length > 0) {
    reportSkippedLimit(warnings, skipped.length);
  }
  return { skipped, warnings };
}

export async function deliverIncomingShareToChoice(
  share: IncomingShareDraft,
  choice: ShareDestinationChoice,
  deps: DeliverIncomingShareDependencies,
): Promise<void> {
  if (choice.kind === "project") {
    rootNavigationRef.dispatch(
      selectWorkspaceDetail({
        name: "Thread",
        params: {
          draft: {
            environmentId: choice.environmentId,
            projectId: choice.projectId,
            incomingShareId: share.id,
          },
        },
      }),
    );
    return;
  }

  if (choice.kind === "openclaw") {
    const target = {
      bindingId: choice.bindingId,
      agentId: choice.agentId,
      sessionKey: choice.sessionKey,
    };
    const draftAtom = openClawChatDraft(choice.environmentId, target);
    const existing = appAtomRegistry.get(draftAtom);
    const nextText = mergeShareDraftText(existing?.text ?? "", share.text);
    const hasSession = existing !== null && existing.sessionId !== null;
    appAtomRegistry.set(draftAtom, {
      draft: {
        text: nextText,
        sessionId: existing?.sessionId ?? null,
        ...(hasSession ? {} : { adoptSessionOnLoad: true }),
        ...(existing?.reply ? { reply: existing.reply } : {}),
        requestId: uuidv4(),
      },
    });
    const scopeKey = JSON.stringify([
      choice.environmentId,
      choice.bindingId,
      choice.agentId,
      choice.sessionKey,
    ]);
    const queued = await queueOpenClawAttachments(
      choice.environmentId,
      scopeKey,
      share.attachments,
    );
    await deps.consumeShare(share.id);
    void donateOpenClawBotShareSuggestion({
      environmentId: choice.environmentId,
      bindingId: choice.bindingId,
      agentId: choice.agentId,
      sessionKey: choice.sessionKey,
      title: choice.title,
      avatar: choice.avatar,
    }).catch(() => undefined);
    rootNavigationRef.dispatch(
      selectWorkspaceDetail({
        name: "OpenClawWorkspace",
        params: {
          environmentId: choice.environmentId,
          view: "chat",
          bindingId: choice.bindingId,
          agentId: choice.agentId,
          sessionKey: choice.sessionKey,
          title: choice.title,
        },
      }),
    );
    showWarnings([...share.warnings, ...queued.warnings], deps.onWarnings);
    return;
  }

  if (choice.kind === "room") {
    const draftAtom = collaborationRoomDraft(choice.environmentId, choice.roomId);
    const existing = appAtomRegistry.get(draftAtom);
    const nextText = mergeShareDraftText(existing?.text ?? "", share.text);
    if (nextText) {
      appAtomRegistry.set(draftAtom, {
        draft: editCollaborationRoomDraft(existing, {
          text: nextText,
          mentionIds: existing?.mentionIds ?? [],
          ...(existing?.records ? { records: existing.records } : {}),
          requestId: uuidv4(),
        }),
      });
    }
    const queued = await queueOpenClawAttachments(
      choice.environmentId,
      choice.roomId,
      share.attachments,
    );
    await deps.consumeShare(share.id);
    void donateCollaborationRoomShareSuggestion({
      environmentId: choice.environmentId,
      roomId: choice.roomId,
      title: choice.title,
    }).catch(() => undefined);
    rootNavigationRef.dispatch(
      selectWorkspaceDetail({
        name: "OpenClawWorkspace",
        params: {
          environmentId: choice.environmentId,
          view: "room",
          roomId: choice.roomId,
          title: choice.title,
        },
      }),
    );
    showWarnings([...share.warnings, ...queued.warnings], deps.onWarnings);
    return;
  }

  // Existing session / Thread
  const serverConfig = appAtomRegistry.get(serverEnvironment.configValueAtom(choice.environmentId));
  const selected = selectIncomingShareAttachmentsForServer({
    attachments: share.attachments,
    serverConfig,
  });
  const attachmentsToMerge = selected.status === "ready" ? selected.attachments : share.attachments;
  const draftKey = scopedThreadKey(choice.environmentId, choice.threadId as ThreadId);
  const { skippedAttachmentCount } = await mergeComposerDraftContent(draftKey, {
    text: share.text,
    attachments: attachmentsToMerge,
    sourceShareId: share.id,
  });
  await deps.consumeShare(share.id);
  const retainedIds = new Set(
    getComposerDraftSnapshot(draftKey).attachments.map((attachment) => attachment.id),
  );
  scheduleUnusedComposerAttachmentCleanup(
    share.attachments.filter((attachment) => !retainedIds.has(attachment.id)),
  );
  const warnings = [...share.warnings, ...(selected.status === "ready" ? selected.warnings : [])];
  reportSkippedLimit(warnings, skippedAttachmentCount);
  rootNavigationRef.dispatch(
    selectWorkspaceDetail({
      name: "Thread",
      params: {
        environmentId: EnvironmentId.make(choice.environmentId),
        threadId: choice.threadId,
      },
    }),
  );
  showWarnings(warnings, deps.onWarnings);
}

export function openNewSessionPickerForShare(shareId: string): void {
  rootNavigationRef.dispatch(StackActions.replace("NewTaskProject", { incomingShareId: shareId }));
}
