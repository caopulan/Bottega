import {
  AuthFilesystemReadScope,
  AuthFilesystemWriteScope,
  type EnvironmentId,
  type ExternalSyncGroupId,
  type ProjectId,
} from "@renaissancemind/contracts";
import { T, useGT, Var } from "gt-react";
import {
  FileCode2Icon,
  FolderSyncIcon,
  GitBranchIcon,
  LaptopIcon,
  Link2Icon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  UnlinkIcon,
} from "lucide-react";
import { useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogAction,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import {
  generateExternalSyncGroupId,
  getExternalSyncBackendBridge,
} from "~/externalSync/externalSyncBridge";
import type { SidebarProjectGroupMember, SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useProjects } from "~/state/entities";
import { useEnvironmentsWithScope } from "~/state/session";
import { useEnvironments } from "~/state/environments";
import { SettingsRow, SettingsSection } from "./settingsLayout";

function syncSourceLabel(
  source: "project_binding" | "marker_file" | "root_rule",
  gt: ReturnType<typeof useGT>,
): string {
  switch (source) {
    case "project_binding":
      return gt("Project binding");
    case "marker_file":
      return gt(".bottega-sync marker");
    case "root_rule":
      return gt("Sync root rule");
  }
}

export function ProjectExternalSyncSettings({
  group,
  editableEnvironmentIds,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly editableEnvironmentIds: ReadonlySet<EnvironmentId>;
}) {
  const gt = useGT();
  const allProjects = useProjects();
  const { environments } = useEnvironments();
  const markerReaders = useEnvironmentsWithScope(environments, AuthFilesystemReadScope);
  const markerWriters = useEnvironmentsWithScope(environments, AuthFilesystemWriteScope);
  const environmentById = new Map(environments.map((env) => [env.environmentId, env]));

  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [selectedCandidateKey, setSelectedCandidateKey] = useState<string>("");
  const [isMutating, setIsMutating] = useState(false);

  if (group.isScratch) return null;

  const syncedMembers = group.memberProjects.filter((member) => member.syncIdentity != null);
  const activeSyncId: ExternalSyncGroupId | null = syncedMembers[0]?.syncIdentity?.id ?? null;
  const hasGitMembers = group.memberProjects.some((member) => member.repositoryIdentity != null);

  const memberKeySet = new Set(
    group.memberProjects.map((member) => `${member.environmentId}:${member.id}`),
  );
  const linkableCandidates = allProjects
    .filter((candidate) => {
      if (candidate.archivedAt != null || candidate.isScratch) return false;
      if (memberKeySet.has(`${candidate.environmentId}:${candidate.id}`)) return false;
      const env = environmentById.get(candidate.environmentId);
      if (
        !env?.serverConfig?.environment.capabilities.externalSyncV1 ||
        env.connection.phase !== "connected"
      )
        return false;
      return editableEnvironmentIds.has(candidate.environmentId);
    })
    .map((candidate) => {
      const env = environmentById.get(candidate.environmentId);
      return {
        key: `${candidate.environmentId}:${candidate.id}`,
        project: candidate,
        environmentLabel: env?.label ?? candidate.environmentId,
      };
    });

  const selectedCandidate =
    linkableCandidates.find((entry) => entry.key === selectedCandidateKey) ??
    linkableCandidates[0] ??
    null;

  const canWriteAllMembers = group.memberProjects.every(
    (member) =>
      editableEnvironmentIds.has(member.environmentId) &&
      environmentById.get(member.environmentId)?.serverConfig?.environment.capabilities
        .externalSyncV1 === true,
  );

  const anyMemberSupportsExternalSync = group.memberProjects.some(
    (member) =>
      environmentById.get(member.environmentId)?.serverConfig?.environment.capabilities
        .externalSyncV1 === true,
  );

  const anyMemberSupportsMarkers = group.memberProjects.some(
    (member) =>
      environmentById.get(member.environmentId)?.serverConfig?.environment.capabilities
        .externalSyncMarkerV1 === true,
  );

  const handleLinkCandidate = async () => {
    if (!selectedCandidate) return;
    setIsMutating(true);
    const bridge = getExternalSyncBackendBridge();
    const targetSyncId =
      activeSyncId ?? selectedCandidate.project.syncIdentity?.id ?? generateExternalSyncGroupId();

    const targets: Array<{
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly expectedRevision: number;
      readonly label: string;
    }> = [
      ...group.memberProjects.map((member) => ({
        environmentId: member.environmentId,
        projectId: member.id,
        expectedRevision: member.syncRevision ?? 0,
        label: member.environmentLabel ?? member.environmentId,
      })),
      {
        environmentId: selectedCandidate.project.environmentId,
        projectId: selectedCandidate.project.id,
        expectedRevision: selectedCandidate.project.syncRevision ?? 0,
        label: selectedCandidate.environmentLabel,
      },
    ];

    const failures: string[] = [];
    for (const target of targets) {
      try {
        await bridge.updateProjectSyncPolicy({
          environmentId: target.environmentId,
          projectId: target.projectId,
          change: {
            expectedRevision: target.expectedRevision,
            policy: { kind: "bound", id: targetSyncId },
          },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : gt("Unknown error");
        failures.push(`${target.label}: ${message}`);
      }
    }

    setIsMutating(false);
    if (failures.length === 0) {
      setLinkDialogOpen(false);
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title: gt("Linked synced directory"),
          description: gt("{environment} ({path}) joined this external sync group.", {
            environment: selectedCandidate.environmentLabel,
            path: selectedCandidate.project.workspaceRoot,
          }),
        }),
      );
      return;
    }

    toastManager.add(
      stackedThreadToast({
        type: "warning",
        title:
          failures.length < targets.length
            ? gt("Partially linked synced directories")
            : gt("Could not link synced directory"),
        description: failures.join(" · "),
      }),
    );
  };

  const handleMemberPolicyChange = async (
    member: SidebarProjectGroupMember,
    policy: { readonly kind: "disabled" } | { readonly kind: "inherit" },
  ) => {
    setIsMutating(true);
    const bridge = getExternalSyncBackendBridge();
    try {
      await bridge.updateProjectSyncPolicy({
        environmentId: member.environmentId,
        projectId: member.id,
        change: {
          expectedRevision: member.syncRevision ?? 0,
          policy,
        },
      });
      toastManager.add(
        stackedThreadToast({
          type: "info",
          title:
            policy.kind === "disabled"
              ? gt("Unlinked checkout from external sync")
              : gt("Restored automatic sync detection"),
          description: gt("Files on disk and thread history were not modified."),
        }),
      );
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not update sync binding"),
          description: error instanceof Error ? error.message : gt("An error occurred."),
        }),
      );
    }
    setIsMutating(false);
  };

  const handleMarkerAction = async (
    member: SidebarProjectGroupMember,
    action: "create" | "refresh",
  ) => {
    setIsMutating(true);
    const bridge = getExternalSyncBackendBridge();
    try {
      const result = await bridge.syncMarker(member.environmentId, {
        projectId: member.id,
        action,
        expectedRevision: member.syncRevision ?? 0,
        ...(action === "create" ? { id: activeSyncId ?? generateExternalSyncGroupId() } : {}),
      });
      if (result.status === "conflict") {
        toastManager.add(
          stackedThreadToast({
            type: "warning",
            title: gt("Existing .bottega-sync marker has a different ID"),
            description: result.conflictMarkerId ?? undefined,
          }),
        );
      } else if (result.status === "invalid") {
        toastManager.add(
          stackedThreadToast({
            type: "warning",
            title: gt(".bottega-sync marker is invalid"),
            description: gt("Expected a single lowercase UUID in a regular file."),
          }),
        );
      } else {
        toastManager.add(
          stackedThreadToast({
            type: "success",
            title:
              action === "create"
                ? gt("Created .bottega-sync marker")
                : gt("Refreshed .bottega-sync marker"),
            description: result.markerId ?? gt("No marker file found in this directory."),
          }),
        );
      }
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not update .bottega-sync marker"),
          description: error instanceof Error ? error.message : gt("An error occurred."),
        }),
      );
    }
    setIsMutating(false);
  };

  return (
    <>
      <SettingsSection
        id="project-external-sync"
        title={gt("External file sync")}
        icon={<FolderSyncIcon className="size-4 text-muted-foreground" />}
        headerAction={
          <div className="flex flex-wrap items-center gap-1.5">
            {activeSyncId ? (
              <Badge variant="success" size="sm">
                {gt("{count, plural, one {{count} synced folder} other {{count} synced folders}}", {
                  count: syncedMembers.length,
                })}
              </Badge>
            ) : (
              <Badge variant="outline" size="sm">
                <T>Not linked</T>
              </Badge>
            )}
            {activeSyncId && hasGitMembers ? (
              <Badge variant="info" size="sm">
                <T>Git + External sync</T>
              </Badge>
            ) : null}
          </div>
        }
      >
        <SettingsRow
          title={gt("Cross-device directory link")}
          description={gt(
            "Link folders synced by Synology Drive, iCloud, Dropbox, or a shared NAS mount. Threads stay on their own device, while local file opening verifies SHA-256 on both sides first.",
          )}
          status={
            activeSyncId ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-2xs text-muted-foreground">
                <Link2Icon className="size-3" />
                {activeSyncId}
              </span>
            ) : !anyMemberSupportsExternalSync ? (
              <span className="text-xs text-muted-foreground">
                <T>Update connected servers to enable external file sync bindings.</T>
              </span>
            ) : undefined
          }
          control={
            <Button
              size="sm"
              variant="outline"
              disabled={isMutating || !canWriteAllMembers || linkableCandidates.length === 0}
              onClick={() => {
                setSelectedCandidateKey(linkableCandidates[0]?.key ?? "");
                setLinkDialogOpen(true);
              }}
            >
              <PlusIcon />
              <T>Link another device</T>
            </Button>
          }
        >
          <div className="space-y-2 pb-3 pt-2">
            {group.memberProjects.map((member) => {
              const env = environmentById.get(member.environmentId);
              const canWrite = editableEnvironmentIds.has(member.environmentId);
              const supportsMarker =
                env?.serverConfig?.environment.capabilities.externalSyncMarkerV1 === true;
              const isDisabled = member.syncPolicy?.kind === "disabled";
              return (
                <div
                  key={member.physicalProjectKey}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/50 bg-background/70 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <LaptopIcon className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-medium text-foreground">
                          {member.environmentLabel ?? member.environmentId}
                        </span>
                        {member.syncIdentity ? (
                          <Badge variant="info" size="sm">
                            {syncSourceLabel(member.syncIdentity.source, gt)}
                          </Badge>
                        ) : isDisabled ? (
                          <Badge variant="secondary" size="sm">
                            <T>Sync disabled</T>
                          </Badge>
                        ) : null}
                        {member.repositoryIdentity ? (
                          <Badge variant="outline" size="sm">
                            <GitBranchIcon />
                            {/* oxlint-disable-next-line bottega/no-untranslated-copy -- Git is a product name */}
                            Git
                          </Badge>
                        ) : null}
                      </div>
                      <p className="truncate font-mono text-2xs text-muted-foreground">
                        {member.workspaceRoot}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {anyMemberSupportsMarkers && supportsMarker && canWrite ? (
                      <>
                        <Button
                          size="xs"
                          variant="ghost-muted"
                          disabled={isMutating || !markerReaders.has(member.environmentId)}
                          onClick={() => void handleMarkerAction(member, "refresh")}
                        >
                          <RefreshCwIcon />
                          <T>Refresh marker</T>
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost-muted"
                          disabled={
                            isMutating ||
                            !markerReaders.has(member.environmentId) ||
                            !markerWriters.has(member.environmentId)
                          }
                          onClick={() => void handleMarkerAction(member, "create")}
                        >
                          <FileCode2Icon />
                          <T>Write .bottega-sync</T>
                        </Button>
                      </>
                    ) : null}
                    {member.syncIdentity && canWrite ? (
                      <Button
                        size="xs"
                        variant="ghost-muted"
                        disabled={isMutating}
                        onClick={() => void handleMemberPolicyChange(member, { kind: "disabled" })}
                      >
                        <UnlinkIcon />
                        <T>Unlink</T>
                      </Button>
                    ) : isDisabled && canWrite ? (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={isMutating}
                        onClick={() => void handleMemberPolicyChange(member, { kind: "inherit" })}
                      >
                        <RotateCcwIcon />
                        <T>Restore auto-sync</T>
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </SettingsRow>
      </SettingsSection>

      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              <T>Link synced folder on another device</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                Choose a registered project folder on a connected device that mirrors{" "}
                <Var>{group.displayName}</Var>. Bottega writes the same sync group ID to both
                servers without modifying files inside your folder.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            {linkableCandidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <T>
                  No other connected projects are available to link. Add the synced folder as a
                  project on the other device first.
                </T>
              </p>
            ) : (
              <div className="space-y-2">
                <label
                  className="text-xs font-medium text-foreground"
                  htmlFor="external-sync-link-select"
                >
                  <T>Target project folder</T>
                </label>
                <Select
                  value={selectedCandidate?.key ?? ""}
                  onValueChange={(value) => {
                    if (typeof value === "string") setSelectedCandidateKey(value);
                  }}
                >
                  <SelectTrigger id="external-sync-link-select" size="sm">
                    <SelectValue>
                      {selectedCandidate
                        ? `${selectedCandidate.environmentLabel} · ${selectedCandidate.project.title}`
                        : gt("Select a folder")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {linkableCandidates.map((candidate) => (
                      <SelectItem hideIndicator key={candidate.key} value={candidate.key}>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium">
                            {candidate.environmentLabel} · {candidate.project.title}
                          </div>
                          <div className="truncate font-mono text-2xs text-muted-foreground">
                            {candidate.project.workspaceRoot}
                          </div>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
                {selectedCandidate ? (
                  <p className="truncate font-mono text-2xs text-muted-foreground">
                    {selectedCandidate.project.workspaceRoot}
                  </p>
                ) : null}
              </div>
            )}
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button size="sm" variant="ghost" />}>
              <T>Cancel</T>
            </DialogClose>
            <DialogAction
              size="sm"
              disabled={isMutating || selectedCandidate === null}
              onClick={() => void handleLinkCandidate()}
            >
              <T>Link directories</T>
            </DialogAction>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
