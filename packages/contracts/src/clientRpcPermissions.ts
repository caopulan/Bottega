import { TokenFlowLocalCommand } from "./tokenFlow.ts";
import { isOpenClawSessionFileMethod } from "./openClaw.ts";
import { isShowAiTabId } from "./showAi.ts";
import * as Schema from "effect/Schema";
import { GitPreparePullRequestThreadInput, GitRunStackedActionInput } from "./git.ts";
import {
  AuthAccessWriteScope,
  AuthDiagnosticsReadScope,
  AuthEnvironmentMaintainScope,
  AuthFilesystemReadScope,
  AuthFilesystemWriteScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthPreviewOperateScope,
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  AuthSourceControlWriteScope,
  AuthTerminalOperateScope,
  type AuthEnvironmentScope,
  mcpClientScopes,
} from "./auth.ts";
import { PeerLinkLinkPairingInput } from "./peerLink.ts";
import { ORCHESTRATION_V2_WS_METHODS } from "./orchestrationV2.ts";
import { ProjectMutation } from "./project.ts";
import {
  requiredScopesForProjectMutation,
  requiredScopesForServerSettingsPatch,
  ClientServerSettingsPatch,
} from "./settings.ts";
import { ProviderInstanceMutation } from "./providerInstance.ts";
import { ProjectsSyncMarkerInput } from "./filesystem.ts";
import { WS_METHODS } from "./rpc.ts";

const OPENCLAW_PANEL_SCOPES = [
  AuthAccessWriteScope,
  AuthSettingsWriteScope,
  AuthProvidersManageScope,
  AuthOrchestrationReadScope,
  AuthOrchestrationOperateScope,
  AuthFilesystemWriteScope,
] as const;

/** Incremental client enforcement; the server still authorizes every request. */
export const CLIENT_GUARDED_RPC_SCOPES = {
  [WS_METHODS.filesystemFingerprint]: AuthFilesystemReadScope,
  [WS_METHODS.shellOpenSyncedFile]: AuthOrchestrationOperateScope,
  [WS_METHODS.filesystemPrepareTemporaryCopy]: AuthFilesystemWriteScope,
  [WS_METHODS.shellOpenTemporaryCopy]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectsSyncMarker]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectsMutate]: AuthOrchestrationOperateScope,
  [WS_METHODS.serverListExternalSyncRules]: AuthSettingsWriteScope,
  [WS_METHODS.privatePushSetMutedBot]: AuthOrchestrationOperateScope,
  [WS_METHODS.privatePushSetDeviceCategories]: AuthSettingsWriteScope,
  [WS_METHODS.openClawPanel]: AuthAccessWriteScope,
  [WS_METHODS.openClawPanelRequest]: AuthAccessWriteScope,
  [WS_METHODS.openClawConfigure]: AuthSettingsWriteScope,
  [WS_METHODS.openClawSetSession]: AuthOrchestrationOperateScope,
  [WS_METHODS.openClawControls]: AuthOrchestrationReadScope,
  [WS_METHODS.openClawOperate]: AuthOrchestrationOperateScope,
  [WS_METHODS.openClawManage]: AuthSettingsWriteScope,
  [WS_METHODS.openClawAssign]: AuthOrchestrationOperateScope,
  [WS_METHODS.openClawProjectSessionSettle]: AuthOrchestrationOperateScope,
  [WS_METHODS.collaborationCommand]: AuthOrchestrationOperateScope,
  [WS_METHODS.collaborationDecide]: AuthOrchestrationOperateScope,
  [WS_METHODS.showAiLibrary]: AuthAccessWriteScope,
  [WS_METHODS.showAiOpen]: AuthAccessWriteScope,
  [WS_METHODS.showAiOpenDesktop]: AuthAccessWriteScope,
  [WS_METHODS.providerAuthRemoveMethod]: AuthProvidersManageScope,
  // An MCP sign-in stores a credential for the agent, as an account sign-in does.
  [WS_METHODS.providerMcpSignInStart]: AuthProvidersManageScope,
  [WS_METHODS.providerMcpSignInComplete]: AuthProvidersManageScope,
  [WS_METHODS.previewClose]: AuthPreviewOperateScope,
  // Stopping a server signals its processes, as closing a terminal does.
  [WS_METHODS.previewStopLocalServer]: AuthTerminalOperateScope,
  [WS_METHODS.tokenFlowManage]: AuthEnvironmentMaintainScope,
  [WS_METHODS.serverRunStorageCleanup]: AuthSettingsWriteScope,
  // Restarts the server, as an update does.
  [WS_METHODS.serverReclaimDatabaseSpace]: AuthEnvironmentMaintainScope,
  [WS_METHODS.serverCheckOtlpEndpoint]: AuthSettingsWriteScope,
  [WS_METHODS.serverCheckSecretSource]: AuthSettingsWriteScope,
  // The agent's commands can read the stored key, as they can read what a sent message names.
  [WS_METHODS.secretsStorePasted]: AuthOrchestrationOperateScope,
  // Listing models spends the stored API key, so only those who can choose a model may.
  [WS_METHODS.serverListTextGeneratorModels]: AuthSettingsWriteScope,
  [WS_METHODS.serverRefreshProviders]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsRunAction]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsUpdate]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsComment]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsUpdateComment]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSubmitReview]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsReplyToThread]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetThreadResolution]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetReaction]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetFilesViewed]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsRequestReviewers]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetLabels]: AuthSourceControlWriteScope,
  [WS_METHODS.issuesCreate]: AuthSourceControlWriteScope,
  [WS_METHODS.issuesComment]: AuthSourceControlWriteScope,
  [WS_METHODS.issuesUpdate]: AuthSourceControlWriteScope,
  [WS_METHODS.issuesSetState]: AuthSourceControlWriteScope,
  [WS_METHODS.issuesReact]: AuthSourceControlWriteScope,
  // A tracker credential and a project's binding are settings, saved under the same grant.
  [WS_METHODS.issueTrackersConnect]: AuthSettingsWriteScope,
  [WS_METHODS.issueTrackersBindProject]: AuthSettingsWriteScope,
  // Writing a guide runs a model on this environment's providers, which reading one does not.
  [WS_METHODS.pullRequestsGenerateReviewGuide]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectsCreateFromThread]: AuthOrchestrationOperateScope,
  [WS_METHODS.threadsMoveWorkspace]: AuthOrchestrationOperateScope,
  [WS_METHODS.sourceControlCloneRepository]: AuthSourceControlWriteScope,
  [WS_METHODS.sourceControlPublishRepository]: AuthSourceControlWriteScope,
  [WS_METHODS.sourceControlStar]: AuthSourceControlWriteScope,
  // Signing in replaces the server's GitHub credential, as saving a token in Settings does.
  [WS_METHODS.sourceControlSignInStart]: AuthSettingsWriteScope,
  [WS_METHODS.sourceControlSignInWait]: AuthSettingsWriteScope,
  [WS_METHODS.sourceControlSignInCancel]: AuthSettingsWriteScope,
  [WS_METHODS.projectCloneStart]: AuthSourceControlWriteScope,
  [WS_METHODS.projectCloneCancel]: AuthSourceControlWriteScope,
  [WS_METHODS.projectCloneRetry]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsPull]: AuthSourceControlWriteScope,
  [WS_METHODS.gitRunStackedAction]: AuthSourceControlWriteScope,
  [WS_METHODS.gitPreparePullRequestThread]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsCreateWorktree]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsRemoveWorktree]: AuthSourceControlWriteScope,
  [WS_METHODS.workspaceAddTaskFolderRepository]: AuthSourceControlWriteScope,
  // The server runs an approved layout command: approving one is running code there, as a terminal does.
  [WS_METHODS.workspaceApproveLayoutCommands]: AuthTerminalOperateScope,
  [WS_METHODS.vcsCreateRef]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsSwitchRef]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsInit]: AuthSourceControlWriteScope,

  // Starts an agent session on this environment that can read its logs and database.
  [WS_METHODS.serverPrepareTriage]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksUpsert]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksSetEnabled]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksRunNow]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksRotateWebhookToken]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.stopWorkflow]: AuthOrchestrationOperateScope,
  // An answer, a resume and a cancel each decide what a run's agents do next.
  [WS_METHODS.workflowsAnswer]: AuthOrchestrationOperateScope,
  [WS_METHODS.workflowsResume]: AuthOrchestrationOperateScope,
  [WS_METHODS.workflowsCancel]: AuthOrchestrationOperateScope,
  // The server runs this file: saving it is running code there, as a terminal does.
  [WS_METHODS.workflowsSaveDefinition]: AuthTerminalOperateScope,
  [WS_METHODS.workflowsDeleteDefinition]: AuthTerminalOperateScope,
  // Force stop kills agent processes, as Stop on a terminal does.
  [ORCHESTRATION_V2_WS_METHODS.forceStopThread]: AuthOrchestrationOperateScope,
  // A guest link hands thread access to someone outside, like a pairing link.
  [WS_METHODS.guestShareCreate]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksLink]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksUnlink]: AuthAccessWriteScope,
  // A link lets every agent here reach the other environment: Settings' bar.
  [WS_METHODS.peerLinksAnswerRequest]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksPairClient]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksPairLink]: AuthAccessWriteScope,
  // Moving a thread ends its work here and starts it on the linked environment.
  [WS_METHODS.threadHandoffStart]: AuthOrchestrationOperateScope,
  [WS_METHODS.threadHandoffCancel]: AuthOrchestrationOperateScope,
  [WS_METHODS.threadHandoffAdopt]: AuthOrchestrationOperateScope,
  // Send stores and sends a report from a thread's turn: the bar of running that thread.
  [WS_METHODS.agentFeedbackAnswerRequest]: AuthOrchestrationOperateScope,
  [WS_METHODS.consentAnswerRequest]: AuthOrchestrationOperateScope,
  [WS_METHODS.privatePushSaveConfig]: AuthSettingsWriteScope,
  [WS_METHODS.privatePushRemoveDevice]: AuthSettingsWriteScope,
  [WS_METHODS.privatePushSendTest]: AuthSettingsWriteScope,
  [WS_METHODS.surfaceOpen]: AuthOrchestrationOperateScope,
  [WS_METHODS.surfaceSelectWindow]: AuthOrchestrationOperateScope,
  [WS_METHODS.surfaceSetInputMode]: AuthOrchestrationOperateScope,
  [WS_METHODS.surfaceClose]: AuthOrchestrationOperateScope,
  [WS_METHODS.surfaceRequestPermission]: AuthOrchestrationOperateScope,
  [WS_METHODS.surfaceConfigure]: AuthSettingsWriteScope,
  [WS_METHODS.surfaceAct]: AuthOrchestrationOperateScope,
  [WS_METHODS.surfaceTailRemote]: AuthOrchestrationOperateScope,
} as const;
export type ClientGuardedRpcTag = keyof typeof CLIENT_GUARDED_RPC_SCOPES;

const decodePrepareThread = Schema.decodeUnknownSync(GitPreparePullRequestThreadInput);
const decodeStackedAction = Schema.decodeUnknownSync(GitRunStackedActionInput);
const decodeSyncProjectMutation = Schema.decodeUnknownSync(ProjectMutation);
const decodeSettingsUpdate = Schema.decodeUnknownSync(
  Schema.toType(
    Schema.Struct({
      patch: ClientServerSettingsPatch,
      providerInstanceMutation: Schema.optionalKey(ProviderInstanceMutation),
    }),
  ),
);
const isTokenFlowLocalCommand = Schema.is(TokenFlowLocalCommand);
const decodeSyncMarker = Schema.decodeUnknownSync(ProjectsSyncMarkerInput);
const decodeLinkPairing = Schema.decodeUnknownSync(PeerLinkLinkPairingInput);

export function clientRpcRequiredScopes(
  method: string,
  input: unknown,
): readonly AuthEnvironmentScope[] {
  if (method === WS_METHODS.tokenFlowManage)
    return [
      AuthEnvironmentMaintainScope,
      AuthSettingsWriteScope,
      AuthProvidersManageScope,
      AuthDiagnosticsReadScope,
      ...(typeof input === "object" &&
      input !== null &&
      "action" in input &&
      !isTokenFlowLocalCommand(input)
        ? [AuthAccessWriteScope]
        : []),
    ];
  if (method === WS_METHODS.projectsMutate && input !== undefined)
    return requiredScopesForProjectMutation(decodeSyncProjectMutation(input));
  if (method === WS_METHODS.serverUpdateSettings && input !== undefined) {
    const { patch, providerInstanceMutation } = decodeSettingsUpdate(input);
    const scopes = requiredScopesForServerSettingsPatch(patch);
    if (!providerInstanceMutation) return scopes;
    return Object.values(patch).every((value) => value === undefined)
      ? [AuthProvidersManageScope]
      : [...new Set([...scopes, AuthProvidersManageScope])];
  }
  if (method === WS_METHODS.shellOpenSyncedFile || method === WS_METHODS.shellOpenTemporaryCopy)
    return [AuthFilesystemReadScope, AuthOrchestrationOperateScope];
  if (method === WS_METHODS.projectsSyncMarker) {
    return input !== undefined && decodeSyncMarker(input).action === "create"
      ? [AuthOrchestrationOperateScope, AuthFilesystemReadScope, AuthFilesystemWriteScope]
      : [AuthOrchestrationOperateScope, AuthFilesystemReadScope];
  }
  if (
    (method === WS_METHODS.previewResize ||
      method === WS_METHODS.previewAdjust ||
      method === WS_METHODS.previewClose ||
      method === WS_METHODS.previewReportStatus) &&
    typeof input === "object" &&
    input !== null &&
    "tabId" in input &&
    isShowAiTabId(input.tabId)
  ) {
    return [AuthPreviewOperateScope, AuthAccessWriteScope];
  }
  if (method === WS_METHODS.openClawPanel || method === WS_METHODS.openClawPanelRequest) {
    if (
      typeof input === "object" &&
      input !== null &&
      "fileSession" in input &&
      typeof input.fileSession === "string" &&
      (method === WS_METHODS.openClawPanel ||
        ("method" in input && isOpenClawSessionFileMethod(input.method)))
    ) {
      const read = [AuthOrchestrationReadScope, AuthFilesystemReadScope] as const;
      return "method" in input && input.method === "sessions.files.set"
        ? [...read, AuthFilesystemWriteScope]
        : read;
    }
    return OPENCLAW_PANEL_SCOPES;
  }
  if (
    method === WS_METHODS.openClawControls &&
    typeof input === "object" &&
    input !== null &&
    "includeModels" in input &&
    input.includeModels === true
  )
    return [AuthOrchestrationReadScope, AuthOrchestrationOperateScope];
  if (
    method === WS_METHODS.openClawSetSession &&
    typeof input === "object" &&
    input !== null &&
    "change" in input &&
    typeof input.change === "object" &&
    input.change !== null &&
    "kind" in input.change &&
    input.change.kind === "agentModel"
  )
    return [AuthSettingsWriteScope, AuthProvidersManageScope, AuthOrchestrationOperateScope];
  if (method === WS_METHODS.openClawConfigure)
    return [AuthSettingsWriteScope, AuthProvidersManageScope, AuthAccessWriteScope];
  if (method === WS_METHODS.openClawManage) {
    const required: AuthEnvironmentScope[] = [
      AuthSettingsWriteScope,
      AuthOrchestrationOperateScope,
    ];
    if (
      typeof input === "object" &&
      input !== null &&
      "kind" in input &&
      (input.kind === "saveFile" || input.kind === "initializeRole")
    )
      return [...required, AuthFilesystemWriteScope];
    return required;
  }
  if (method === WS_METHODS.showAiOpen)
    return [AuthAccessWriteScope, AuthPreviewOperateScope, AuthOrchestrationReadScope];
  if (method === WS_METHODS.gitPreparePullRequestThread && input !== undefined) {
    const payload = decodePrepareThread(input);
    if (payload.mode === "worktree" && payload.threadId !== undefined)
      return [AuthSourceControlWriteScope, AuthOrchestrationOperateScope];
  }
  if (method === WS_METHODS.gitRunStackedAction && input !== undefined) {
    const payload = decodeStackedAction(input);
    if (
      payload.threadId !== undefined &&
      (payload.action === "create_pr" || payload.action === "commit_push_pr")
    )
      return [AuthSourceControlWriteScope, AuthOrchestrationReadScope];
  }
  // Handing out access takes holding it: the caller gets back a credential it can spend itself.
  if (method === WS_METHODS.peerLinksPairLink && input !== undefined) {
    const held = mcpClientScopes(decodeLinkPairing(input).access);
    return [AuthAccessWriteScope, ...held];
  }
  if (method === WS_METHODS.guestShareCreate) {
    return [AuthAccessWriteScope, AuthOrchestrationReadScope];
  }
  if (
    method === WS_METHODS.privatePushSaveConfig &&
    typeof input === "object" &&
    input !== null &&
    (("privateKeyPem" in input && input.privateKeyPem !== undefined) ||
      ("clearPrivateKey" in input && input.clearPrivateKey === true))
  ) {
    return [AuthSettingsWriteScope, AuthProvidersManageScope];
  }
  return Object.hasOwn(CLIENT_GUARDED_RPC_SCOPES, method)
    ? [CLIENT_GUARDED_RPC_SCOPES[method as ClientGuardedRpcTag]]
    : [];
}
