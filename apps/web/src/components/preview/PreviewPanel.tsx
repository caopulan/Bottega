import { useThreadPreviewState } from "~/previewStateStore";
import { ServerBrowserSurface } from "~/browser/ServerBrowserSurface";
import { showPreviewPopup } from "./showPreviewPopup";
import { useGT } from "gt-react";
import {
  AuthAccessWriteScope,
  AuthPreviewOperateScope,
  type PreviewAnnotationPayload,
  type ScopedThreadRef,
} from "@t3tools/contracts";

import type { ComposerImageAttachment } from "~/composerDraftStore";
import { usePreviewAvailable } from "~/browser/previewRuntime";
import { useEnvironmentScope } from "~/state/session";

import { PreviewPanelShell, type PreviewPanelMode } from "./PreviewPanelShell";
import { PreviewView } from "./PreviewView";

interface Props {
  mode: PreviewPanelMode;
  threadRef: ScopedThreadRef;
  tabId?: string | null;
  configuredUrls?: ReadonlyArray<string> | undefined;
  visible: boolean;
  onSendAnnotation?: (
    annotation: PreviewAnnotationPayload,
    image: ComposerImageAttachment | null,
  ) => void;
}

export function PreviewPanel({
  mode,
  threadRef,
  tabId,
  configuredUrls,
  visible,
  onSendAnnotation,
}: Props) {
  const available = usePreviewAvailable(threadRef.environmentId);
  const gt = useGT();
  const canOperatePreview = useEnvironmentScope(threadRef.environmentId, AuthPreviewOperateScope);
  const canUseShowAi = useEnvironmentScope(threadRef.environmentId, AuthAccessWriteScope);
  const { sessions } = useThreadPreviewState(threadRef);
  const showAi = tabId ? sessions[tabId]?.showAi : undefined;
  if (showAi && !canUseShowAi) return null;
  if (!canOperatePreview || !available) {
    return (
      <PreviewPanelShell mode={mode}>
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="max-w-sm text-sm text-muted-foreground">
            {canOperatePreview
              ? gt("Preview is only available in the T3 Code desktop app.")
              : gt("Pair this client again with preview access to control browser previews.")}
          </p>
        </div>
      </PreviewPanelShell>
    );
  }

  return (
    <PreviewPanelShell mode={mode}>
      {showAi && tabId ? (
        <ServerBrowserSurface
          key={tabId}
          environmentId={threadRef.environmentId}
          threadId={threadRef.threadId}
          tabId={tabId}
          visible={visible}
          onPopup={(id) => showPreviewPopup(threadRef, id, "panel")}
          className="size-full min-h-0 flex-1"
        />
      ) : (
        <PreviewView
          threadRef={threadRef}
          {...(tabId !== undefined ? { tabId } : {})}
          configuredUrls={configuredUrls}
          visible={visible}
          {...(onSendAnnotation ? { onSendAnnotation } : {})}
        />
      )}
    </PreviewPanelShell>
  );
}
