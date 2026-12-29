import { scopedProjectKey, scopeProjectRef } from "../environment/scoped.ts";
import {
  repositoryGroupingKeyOf,
  type EnvironmentAvatar,
  type EnvironmentAvatars,
  type EnvironmentId,
  type ProjectCustomGroup,
  type ProjectIconOverride,
  type ProjectId,
  type RepositoryIdentity,
  type ScopedProjectRef,
  type ServerConfig,
  type SidebarProjectGroupingMode,
} from "@renaissancemind/contracts";
import type { ClientSettings } from "@renaissancemind/contracts/settings";

import type { EnvironmentProject } from "./models.ts";
import { normalizeProjectPathForComparison } from "./projects.ts";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

const SCRATCH_PROJECT_SCOPE_KEY = "\0no-project";
const EXTERNAL_SYNC_PROJECT_SCOPE_PREFIX = "\0external-sync/";

export type EffectiveSidebarProjectGroupingMode = SidebarProjectGroupingMode | "external_sync";

export interface ProjectGroupingSettings {
  readonly sidebarProjectGroupingMode: SidebarProjectGroupingMode;
  readonly sidebarProjectGroupingOverrides: Record<string, SidebarProjectGroupingMode>;
  readonly sidebarExternalSyncOverrides?: Readonly<Record<string, boolean>> | undefined;
}

export type ProjectGroupingMode = SidebarProjectGroupingMode;

export function selectProjectGroupingSettings(settings: ClientSettings): ProjectGroupingSettings {
  return {
    sidebarProjectGroupingMode: settings.sidebarProjectGroupingMode,
    sidebarProjectGroupingOverrides: settings.sidebarProjectGroupingOverrides,
    sidebarExternalSyncOverrides: settings.sidebarExternalSyncOverrides,
  };
}

export function isExternalSyncProjectGroupKey(key: string): boolean {
  return key.startsWith(EXTERNAL_SYNC_PROJECT_SCOPE_PREFIX);
}

function uniqueNonEmptyValues(values: ReadonlyArray<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const trimmed = value?.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    unique.push(trimmed);
  }
  return unique;
}

function deriveRepositoryRelativeProjectPath(
  project: Pick<EnvironmentProject, "workspaceRoot" | "repositoryIdentity">,
): string | null {
  const rootPath = project.repositoryIdentity?.rootPath?.trim();
  if (!rootPath) {
    return null;
  }

  const normalizedProjectPath = normalizeProjectPathForComparison(project.workspaceRoot);
  const normalizedRootPath = normalizeProjectPathForComparison(rootPath);
  if (normalizedProjectPath.length === 0 || normalizedRootPath.length === 0) {
    return null;
  }

  if (normalizedProjectPath === normalizedRootPath) {
    return "";
  }

  const separator = normalizedRootPath.includes("\\") ? "\\" : "/";
  const rootPrefix = `${normalizedRootPath}${separator}`;
  if (!normalizedProjectPath.startsWith(rootPrefix)) {
    return null;
  }

  return normalizedProjectPath.slice(rootPrefix.length).replaceAll("\\", "/");
}

/** The project's workspace root is its repository's git top-level, not a sub-folder. */
function isRepositoryRootProject(
  project: Pick<EnvironmentProject, "workspaceRoot" | "repositoryIdentity">,
): boolean {
  return deriveRepositoryRelativeProjectPath(project) === "";
}

/** A group's default checkout for new threads: its repository root, else its first member. */
function selectGroupDefaultProject<
  TProject extends Pick<EnvironmentProject, "workspaceRoot" | "repositoryIdentity">,
>(projects: ReadonlyArray<TProject>): TProject | undefined {
  return projects.find(isRepositoryRootProject) ?? projects[0];
}

export function derivePhysicalProjectKeyFromPath(environmentId: string, cwd: string): string {
  return `${environmentId}:${normalizeProjectPathForComparison(cwd)}`;
}

export function derivePhysicalProjectKey(
  project: Pick<EnvironmentProject, "environmentId" | "workspaceRoot">,
): string {
  return derivePhysicalProjectKeyFromPath(project.environmentId, project.workspaceRoot);
}

function deriveProjectGroupingOverrideKey(
  project: Pick<EnvironmentProject, "environmentId" | "workspaceRoot">,
): string {
  return derivePhysicalProjectKey(project);
}

export function getProjectOrderKey(
  project: Pick<EnvironmentProject, "environmentId" | "workspaceRoot">,
): string {
  return derivePhysicalProjectKey(project);
}

export function resolveCheckoutEffectiveGroupingMode(
  project: Pick<EnvironmentProject, "environmentId" | "workspaceRoot">,
  settings: ProjectGroupingSettings,
): EffectiveSidebarProjectGroupingMode | "inherit" {
  const overrideKey = deriveProjectGroupingOverrideKey(project);
  const explicitBase = settings.sidebarProjectGroupingOverrides?.[overrideKey];
  if (explicitBase !== undefined) return explicitBase;
  if (settings.sidebarExternalSyncOverrides?.[overrideKey] === true) return "external_sync";
  return "inherit";
}

function resolveProjectGroupingMode(
  project: Pick<EnvironmentProject, "environmentId" | "workspaceRoot">,
  settings: ProjectGroupingSettings,
): {
  readonly override: EffectiveSidebarProjectGroupingMode | null;
  readonly globalMode: SidebarProjectGroupingMode;
} {
  const effective = resolveCheckoutEffectiveGroupingMode(project, settings);
  return {
    override: effective === "inherit" ? null : effective,
    globalMode: settings.sidebarProjectGroupingMode,
  };
}

function deriveExternalSyncKey(
  project: Pick<EnvironmentProject, "syncIdentity" | "isScratch">,
): string | null {
  if (project.isScratch) return null;
  const syncId = project.syncIdentity?.id?.trim();
  if (!syncId || syncId.includes("\0")) return null;
  return `${EXTERNAL_SYNC_PROJECT_SCOPE_PREFIX}${syncId}`;
}

function deriveRepositoryScopedKey(
  project: Pick<EnvironmentProject, "workspaceRoot" | "repositoryIdentity">,
  groupingMode: SidebarProjectGroupingMode,
): string | null {
  const canonicalKey = project.repositoryIdentity
    ? repositoryGroupingKeyOf(project.repositoryIdentity)
    : null;
  // A NUL reserves the scratch and external-sync key namespaces outside repository identities.
  if (!canonicalKey || canonicalKey.includes("\0")) {
    return null;
  }

  if (groupingMode === "repository") {
    return canonicalKey;
  }

  const relativeProjectPath = deriveRepositoryRelativeProjectPath(project);
  if (relativeProjectPath === null) {
    return canonicalKey;
  }

  return relativeProjectPath.length === 0
    ? canonicalKey
    : `${canonicalKey}::${relativeProjectPath}`;
}

function deriveLogicalProjectKey(
  project: Pick<
    EnvironmentProject,
    "environmentId" | "id" | "workspaceRoot" | "repositoryIdentity" | "syncIdentity" | "isScratch"
  >,
  options?: {
    readonly override?: EffectiveSidebarProjectGroupingMode | null;
    readonly groupingMode?: SidebarProjectGroupingMode;
    readonly groupScratchProjects?: boolean;
  },
): string {
  if (options?.groupScratchProjects && project.isScratch) return SCRATCH_PROJECT_SCOPE_KEY;

  const override = options?.override ?? null;
  const globalMode = options?.groupingMode ?? "repository";

  if (override === "separate") {
    return derivePhysicalProjectKey(project);
  }
  if (override === "repository" || override === "repository_path") {
    return (
      deriveRepositoryScopedKey(project, override) ??
      derivePhysicalProjectKey(project) ??
      scopedProjectKey(scopeProjectRef(project.environmentId, project.id))
    );
  }
  if (override === "external_sync") {
    return (
      deriveExternalSyncKey(project) ??
      derivePhysicalProjectKey(project) ??
      scopedProjectKey(scopeProjectRef(project.environmentId, project.id))
    );
  }

  if (globalMode === "separate") {
    return derivePhysicalProjectKey(project);
  }

  const externalSyncKey = deriveExternalSyncKey(project);
  if (externalSyncKey !== null) {
    return externalSyncKey;
  }

  return (
    deriveRepositoryScopedKey(project, globalMode) ??
    derivePhysicalProjectKey(project) ??
    scopedProjectKey(scopeProjectRef(project.environmentId, project.id))
  );
}

export function deriveLogicalProjectKeyFromSettings(
  project: Pick<
    EnvironmentProject,
    "environmentId" | "id" | "workspaceRoot" | "repositoryIdentity" | "syncIdentity" | "isScratch"
  >,
  settings: ProjectGroupingSettings,
  options?: { readonly groupScratchProjects?: boolean },
): string {
  const { override, globalMode } = resolveProjectGroupingMode(project, settings);
  return deriveLogicalProjectKey(project, {
    override,
    groupingMode: globalMode,
    groupScratchProjects: options?.groupScratchProjects ?? false,
  });
}

/** The checkout a new thread in `project`'s group starts in on its environment: the group's root for Git groups. */
export function resolveGroupDefaultProject<TProject extends EnvironmentProject>(
  project: TProject,
  projects: ReadonlyArray<TProject>,
  settings: ProjectGroupingSettings,
): TProject {
  const groupKey = deriveLogicalProjectKeyFromSettings(project, settings);
  if (isExternalSyncProjectGroupKey(groupKey)) {
    return project;
  }
  return (
    projects.find(
      (candidate) =>
        candidate.environmentId === project.environmentId &&
        isRepositoryRootProject(candidate) &&
        deriveLogicalProjectKeyFromSettings(candidate, settings) === groupKey,
    ) ?? project
  );
}

export function resolveScratchProjectScopeKey(
  key: string | null,
  projects: ReadonlyArray<
    Pick<
      EnvironmentProject,
      "environmentId" | "id" | "workspaceRoot" | "repositoryIdentity" | "syncIdentity" | "isScratch"
    >
  >,
  settings: ProjectGroupingSettings = {
    sidebarProjectGroupingMode: "repository",
    sidebarProjectGroupingOverrides: {},
  },
): string | null {
  if (key === null || key === SCRATCH_PROJECT_SCOPE_KEY) return key;
  if (
    projects.some(
      (project) =>
        deriveLogicalProjectKeyFromSettings(project, settings, { groupScratchProjects: true }) ===
        key,
    )
  ) {
    return key;
  }
  return projects.some((project) => {
    if (!project.isScratch) return false;
    const { override, globalMode } = resolveProjectGroupingMode(project, settings);
    const effectiveMode = override ?? globalMode;
    return (
      derivePhysicalProjectKey(project) === key ||
      (effectiveMode !== "separate" &&
        effectiveMode !== "external_sync" &&
        deriveRepositoryScopedKey(project, effectiveMode) === key)
    );
  })
    ? SCRATCH_PROJECT_SCOPE_KEY
    : key;
}

function repositoryShortNameOf(identity: RepositoryIdentity): string | null {
  const originSource =
    identity.origin?.displayName?.trim() || identity.origin?.canonicalKey?.trim();
  if (originSource) {
    return originSource.split("/").filter(Boolean).at(-1) ?? null;
  }
  const directName = identity.name?.trim();
  if (directName) {
    return directName;
  }
  const fallbackSource = identity.displayName?.trim() || identity.canonicalKey.trim();
  return fallbackSource.split("/").filter(Boolean).at(-1) ?? null;
}

export function deriveProjectGroupLabel(input: {
  readonly groupKey: string;
  readonly representative: Pick<EnvironmentProject, "title" | "repositoryIdentity">;
  readonly members: ReadonlyArray<
    Pick<EnvironmentProject, "title" | "hasCustomTitle" | "repositoryIdentity">
  >;
}): string {
  const sharedTitles = uniqueNonEmptyValues(input.members.map((member) => member.title));
  if (sharedTitles.length === 1) {
    return sharedTitles[0]!;
  }

  const isWholeRepositoryGroup = input.members.some(
    (member) =>
      member.repositoryIdentity != null &&
      input.groupKey === repositoryGroupingKeyOf(member.repositoryIdentity),
  );
  if (isWholeRepositoryGroup) {
    const sharedRepositoryNames = uniqueNonEmptyValues(
      input.members.map((member) =>
        member.repositoryIdentity ? repositoryShortNameOf(member.repositoryIdentity) : null,
      ),
    );
    if (sharedRepositoryNames.length === 1) {
      return sharedRepositoryNames[0]!;
    }

    // A whole-repository group is named for the repository, not one member's folder:
    // clones can disagree on its casing. A subfolder group keeps its own title.
    const representativeIdentity = input.representative.repositoryIdentity;
    if (representativeIdentity) {
      return repositoryShortNameOf(representativeIdentity) ?? input.representative.title;
    }
  }

  return input.representative.title;
}

export interface ProjectGroupMember<TProject extends EnvironmentProject = EnvironmentProject> {
  readonly physicalProjectKey: string;
  readonly project: TProject;
}

export interface ProjectGroup<TProject extends EnvironmentProject = EnvironmentProject> {
  readonly key: string;
  readonly label: string;
  readonly representative: TProject;
  readonly members: ReadonlyArray<ProjectGroupMember<TProject>>;
  readonly memberProjectRefs: ReadonlyArray<ScopedProjectRef>;
  /** Clients write every member together. When members still disagree, the project stays visible. */
  readonly pinned: boolean;
  readonly archived: boolean;
}

/** The groups a project picker offers: archived groups left out, pinned ones first. */
export function pickableProjectGroups<
  TGroup extends { readonly pinned: boolean; readonly archived: boolean },
>(groups: ReadonlyArray<TGroup>): TGroup[] {
  const open = groups.filter((group) => !group.archived);
  return [...open.filter((group) => group.pinned), ...open.filter((group) => !group.pinned)];
}

export function isPickableProjectMember(member: Pick<EnvironmentProject, "archivedAt">): boolean {
  return member.archivedAt == null;
}

function isEnvironmentIdArray(
  value: ReadonlySet<EnvironmentId> | ReadonlyArray<EnvironmentId>,
): value is ReadonlyArray<EnvironmentId> {
  return Array.isArray(value);
}

/**
 * Pick the target checkout for a new thread inside a logical project group.
 * When any open copy's environment is connected, choose among connected copies first.
 */
export function selectPreferredProjectGroupMember<
  TProject extends Pick<
    EnvironmentProject,
    "environmentId" | "id" | "workspaceRoot" | "repositoryIdentity" | "archivedAt"
  >,
>(input: {
  readonly members: ReadonlyArray<TProject>;
  readonly connectedEnvironmentIds?:
    | ReadonlySet<EnvironmentId>
    | ReadonlyArray<EnvironmentId>
    | undefined;
  readonly preferredProjectRef?:
    | Pick<ScopedProjectRef, "environmentId" | "projectId">
    | null
    | undefined;
  readonly preferredEnvironmentId?: EnvironmentId | null | undefined;
  readonly representative?: Pick<EnvironmentProject, "environmentId" | "id"> | null | undefined;
  readonly isExternalSync?: boolean | undefined;
}): TProject | undefined {
  const open = input.members.filter(isPickableProjectMember);
  if (open.length === 0) return undefined;

  let connectedOrder: ReadonlyArray<EnvironmentId> | null = null;
  let connectedSet: ReadonlySet<EnvironmentId> | null = null;
  if (input.connectedEnvironmentIds !== undefined) {
    if (isEnvironmentIdArray(input.connectedEnvironmentIds)) {
      connectedOrder = input.connectedEnvironmentIds;
      connectedSet = new Set(input.connectedEnvironmentIds);
    } else {
      connectedSet = input.connectedEnvironmentIds;
    }
  }
  const connectedOpen =
    connectedSet === null ? [] : open.filter((member) => connectedSet.has(member.environmentId));
  const pool = connectedOpen.length > 0 ? connectedOpen : open;
  const pickCandidate = (list: ReadonlyArray<TProject>): TProject | undefined =>
    input.isExternalSync ? list[0] : selectGroupDefaultProject(list);

  const preferredRef = input.preferredProjectRef ?? null;
  if (preferredRef !== null) {
    const exact = pool.find(
      (member) =>
        member.environmentId === preferredRef.environmentId && member.id === preferredRef.projectId,
    );
    if (exact) return exact;
    const sameEnv = pickCandidate(
      pool.filter((member) => member.environmentId === preferredRef.environmentId),
    );
    if (sameEnv) return sameEnv;
  }

  const preferredEnvironmentId = input.preferredEnvironmentId ?? null;
  if (preferredEnvironmentId !== null) {
    const preferredEnv = pickCandidate(
      pool.filter((member) => member.environmentId === preferredEnvironmentId),
    );
    if (preferredEnv) return preferredEnv;
  }

  const representative = input.representative ?? null;
  if (representative !== null) {
    const exactRepresentative = pool.find(
      (member) =>
        member.environmentId === representative.environmentId && member.id === representative.id,
    );
    if (exactRepresentative) return exactRepresentative;
  }

  if (connectedOrder !== null && connectedOpen.length > 0) {
    for (const environmentId of connectedOrder) {
      const ordered = pickCandidate(
        pool.filter((member) => member.environmentId === environmentId),
      );
      if (ordered) return ordered;
    }
  }

  return pickCandidate(pool);
}

/**
 * When a project spans multiple environments and the requested environment is not currently
 * connected, redirect a new thread to a connected open copy in the same logical project group.
 */
export function resolveConnectedProjectForNewThread<TProject extends EnvironmentProject>(input: {
  readonly projectRef: ScopedProjectRef;
  readonly projects: ReadonlyArray<TProject>;
  readonly settings: ProjectGroupingSettings;
  readonly connectedEnvironmentIds: ReadonlySet<EnvironmentId> | ReadonlyArray<EnvironmentId>;
  readonly preferredEnvironmentId?: EnvironmentId | null | undefined;
  readonly groupScratchProjects?: boolean | undefined;
}): ScopedProjectRef {
  const connectedSet = isEnvironmentIdArray(input.connectedEnvironmentIds)
    ? new Set(input.connectedEnvironmentIds)
    : input.connectedEnvironmentIds;
  if (connectedSet.size === 0 || connectedSet.has(input.projectRef.environmentId)) {
    return input.projectRef;
  }
  const requested = input.projects.find(
    (project) =>
      project.environmentId === input.projectRef.environmentId &&
      project.id === input.projectRef.projectId,
  );
  if (!requested) {
    return input.projectRef;
  }
  const groupScratchProjects = input.groupScratchProjects ?? false;
  const projectsByPhysicalKey = new Map<string, TProject[]>();
  for (const project of input.projects) {
    const physicalKey = derivePhysicalProjectKey(project);
    const existing = projectsByPhysicalKey.get(physicalKey);
    if (existing) {
      existing.push(project);
    } else {
      projectsByPhysicalKey.set(physicalKey, [project]);
    }
  }
  const logicalKeyForPhysicalGroup = (physicalProjects: ReadonlyArray<TProject>) => {
    const winner = physicalProjects.reduce((current, candidate) =>
      shouldReplacePhysicalProjectWinner(current, candidate) ? candidate : current,
    );
    const identitySource = selectProjectIdentitySource(physicalProjects, winner);
    const logicalKey = deriveLogicalProjectKeyFromSettings(
      { ...identitySource, syncIdentity: winner.syncIdentity },
      input.settings,
      { groupScratchProjects },
    );
    return { winner, logicalKey };
  };
  const requestedPhysicalProjects = projectsByPhysicalKey.get(derivePhysicalProjectKey(requested));
  if (!requestedPhysicalProjects) {
    return input.projectRef;
  }
  const { logicalKey } = logicalKeyForPhysicalGroup(requestedPhysicalProjects);
  const groupMembers: TProject[] = [];
  for (const physicalProjects of projectsByPhysicalKey.values()) {
    const resolved = logicalKeyForPhysicalGroup(physicalProjects);
    if (resolved.logicalKey === logicalKey) {
      groupMembers.push(resolved.winner);
    }
  }
  const selected = selectPreferredProjectGroupMember({
    members: groupMembers,
    connectedEnvironmentIds: input.connectedEnvironmentIds,
    preferredEnvironmentId: input.preferredEnvironmentId,
    isExternalSync: isExternalSyncProjectGroupKey(logicalKey),
  });
  if (!selected || !connectedSet.has(selected.environmentId)) {
    return input.projectRef;
  }
  return scopeProjectRef(selected.environmentId, selected.id);
}

function projectFreshnessTime(project: EnvironmentProject): number {
  const updatedAtTime = Date.parse(project.updatedAt);
  if (Number.isFinite(updatedAtTime)) {
    return updatedAtTime;
  }
  const createdAtTime = Date.parse(project.createdAt);
  return Number.isFinite(createdAtTime) ? createdAtTime : 0;
}

function shouldReplacePhysicalProjectWinner<TProject extends EnvironmentProject>(
  existing: TProject,
  candidate: TProject,
): boolean {
  const freshnessDelta = projectFreshnessTime(candidate) - projectFreshnessTime(existing);
  return freshnessDelta > 0 || (freshnessDelta === 0 && candidate.id > existing.id);
}

function selectProjectIdentitySource<TProject extends EnvironmentProject>(
  projects: ReadonlyArray<TProject>,
  winner: TProject,
): TProject {
  if (winner.repositoryIdentity !== null) {
    return winner;
  }

  let freshestIdentifiedProject: TProject | null = null;
  for (const project of projects) {
    if (project.repositoryIdentity === null) {
      continue;
    }
    if (
      freshestIdentifiedProject === null ||
      shouldReplacePhysicalProjectWinner(freshestIdentifiedProject, project)
    ) {
      freshestIdentifiedProject = project;
    }
  }
  return freshestIdentifiedProject ?? winner;
}

export function buildProjectGroups<TProject extends EnvironmentProject>(
  input: {
    readonly projects: ReadonlyArray<TProject>;
    readonly settings: ProjectGroupingSettings;
    readonly preferredEnvironmentId?: EnvironmentId | null;
    readonly groupScratchProjects?: boolean;
  },
  resolve: MFunctionType = mFallback,
): ReadonlyArray<ProjectGroup<TProject>> {
  const projectsByPhysicalKey = new Map<string, TProject[]>();
  for (const project of input.projects) {
    const physicalProjectKey = derivePhysicalProjectKey(project);
    const existing = projectsByPhysicalKey.get(physicalProjectKey);
    if (existing) {
      existing.push(project);
    } else {
      projectsByPhysicalKey.set(physicalProjectKey, [project]);
    }
  }

  const logicalKeyByPhysicalKey = new Map<string, string>();
  const groupedMembers = new Map<string, ProjectGroupMember<TProject>[]>();
  for (const [physicalProjectKey, physicalProjects] of projectsByPhysicalKey) {
    const winner = physicalProjects.reduce((current, candidate) =>
      shouldReplacePhysicalProjectWinner(current, candidate) ? candidate : current,
    );
    const identitySource = selectProjectIdentitySource(physicalProjects, winner);
    const { override, globalMode } = resolveProjectGroupingMode(winner, input.settings);
    const logicalKey = deriveLogicalProjectKey(
      {
        ...identitySource,
        // Always take authoritative syncIdentity from the latest winner; never resurrect a cleared binding.
        syncIdentity: winner.syncIdentity,
      },
      {
        override,
        groupingMode: globalMode,
        groupScratchProjects: input.groupScratchProjects ?? false,
      },
    );
    logicalKeyByPhysicalKey.set(physicalProjectKey, logicalKey);
    const member = { physicalProjectKey, project: winner };
    const existing = groupedMembers.get(logicalKey);
    if (existing) {
      existing.push(member);
    } else {
      groupedMembers.set(logicalKey, [member]);
    }
  }

  const projectRefsByLogicalKey = new Map<string, ScopedProjectRef[]>();
  const seenProjectRefs = new Set<string>();
  for (const project of input.projects) {
    const physicalProjectKey = derivePhysicalProjectKey(project);
    const logicalKey =
      logicalKeyByPhysicalKey.get(physicalProjectKey) ??
      deriveLogicalProjectKeyFromSettings(project, input.settings, {
        groupScratchProjects: input.groupScratchProjects ?? false,
      });
    const projectRefKey = scopedProjectKey(scopeProjectRef(project.environmentId, project.id));
    if (seenProjectRefs.has(projectRefKey)) continue;
    seenProjectRefs.add(projectRefKey);
    const projectRef = scopeProjectRef(project.environmentId, project.id);
    const existing = projectRefsByLogicalKey.get(logicalKey);
    if (existing) {
      existing.push(projectRef);
    } else {
      projectRefsByLogicalKey.set(logicalKey, [projectRef]);
    }
  }

  const preferredEnvironmentId = input.preferredEnvironmentId ?? null;
  return Array.from(groupedMembers, ([key, members]) => {
    const projects = members.map((member) => member.project);
    const pickableProjects = projects.filter(isPickableProjectMember);
    const candidates = pickableProjects.length > 0 ? pickableProjects : projects;
    const isExternalSync = isExternalSyncProjectGroupKey(key);
    const preferredCandidates = preferredEnvironmentId
      ? candidates.filter((project) => project.environmentId === preferredEnvironmentId)
      : [];
    const pickCandidate = (list: ReadonlyArray<TProject>): TProject | undefined =>
      isExternalSync ? list[0] : selectGroupDefaultProject(list);
    const representative = pickCandidate(preferredCandidates) ?? pickCandidate(candidates)!;
    return {
      key,
      label:
        input.groupScratchProjects && representative.isScratch
          ? resolve(msg("No project"))
          : members.length > 1
            ? deriveProjectGroupLabel({
                groupKey: key,
                representative,
                members: members.map((member) => member.project),
              })
            : representative.title,
      representative,
      members,
      memberProjectRefs: projectRefsByLogicalKey.get(key) ?? [],
      pinned: members.some((member) => member.project.pinnedAt != null),
      archived: pickableProjects.length === 0,
    };
  });
}

export function sortProjectsByGroupOrder<
  TProject extends { readonly id: string; readonly environmentId: string },
>(
  projects: ReadonlyArray<TProject>,
  groups: ReadonlyArray<{
    readonly memberProjectRefs: ReadonlyArray<ScopedProjectRef>;
    readonly pinned: boolean;
    readonly archived: boolean;
  }>,
): TProject[] {
  const rankByProject = new Map<string, number>();
  pickableProjectGroups(groups).forEach((group, rank) => {
    for (const ref of group.memberProjectRefs) {
      const key = `${ref.environmentId}\0${ref.projectId}`;
      if (!rankByProject.has(key)) rankByProject.set(key, rank);
    }
  });
  const rankOf = (project: TProject) =>
    rankByProject.get(`${project.environmentId}\0${project.id}`) ?? groups.length;
  return [...projects].sort((left, right) => rankOf(left) - rankOf(right));
}

export function resolveGroupVisualMetadata<
  TProject extends Pick<EnvironmentProject, "projectIcon" | "customGroup" | "updatedAt">,
>(
  representative: TProject,
  members: ReadonlyArray<TProject>,
): Pick<EnvironmentProject, "projectIcon" | "customGroup"> {
  let projectIcon = representative.projectIcon ?? null;
  let projectIconUpdatedAt = projectIcon !== null ? representative.updatedAt : "";
  let customGroup = representative.customGroup ?? null;
  let customGroupUpdatedAt = customGroup !== null ? representative.updatedAt : "";

  for (const member of members) {
    if (member === representative) continue;
    const memberIcon = member.projectIcon ?? null;
    if (
      memberIcon !== null &&
      representative.projectIcon == null &&
      (projectIcon === null || member.updatedAt > projectIconUpdatedAt)
    ) {
      projectIcon = memberIcon;
      projectIconUpdatedAt = member.updatedAt;
    }
    const memberGroup = member.customGroup ?? null;
    if (
      memberGroup !== null &&
      representative.customGroup == null &&
      (customGroup === null || member.updatedAt > customGroupUpdatedAt)
    ) {
      customGroup = memberGroup;
      customGroupUpdatedAt = member.updatedAt;
    }
  }

  return {
    projectIcon,
    customGroup,
  };
}

export interface CrossEnvironmentProjectMetadataBackfill {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectIcon?: ProjectIconOverride;
  readonly customGroup?: ProjectCustomGroup;
}

export interface CrossEnvironmentAvatarBackfill {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly environmentAvatar: EnvironmentAvatar;
}

export interface CrossEnvironmentMetadataSyncPlan {
  readonly projectBackfills: ReadonlyArray<CrossEnvironmentProjectMetadataBackfill>;
  readonly avatarBackfills: ReadonlyArray<CrossEnvironmentAvatarBackfill>;
  readonly avatarLocalCleanupIds: ReadonlyArray<EnvironmentId>;
}

export function planCrossEnvironmentMetadataSync(input: {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly groupingSettings: ProjectGroupingSettings;
  readonly connectedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly serverConfigs: ReadonlyMap<
    EnvironmentId,
    Pick<ServerConfig, "environment" | "settings"> | null
  >;
  readonly canOperateEnvironment: (environmentId: EnvironmentId) => boolean;
  readonly canWriteSettingsEnvironment: (environmentId: EnvironmentId) => boolean;
  readonly localEnvironmentAvatars: EnvironmentAvatars;
}): CrossEnvironmentMetadataSyncPlan {
  const projectBackfills: CrossEnvironmentProjectMetadataBackfill[] = [];
  const groups = buildProjectGroups({
    projects: input.projects,
    settings: input.groupingSettings,
    groupScratchProjects: false,
  });

  for (const group of groups) {
    if (group.members.length < 2 || group.representative.isScratch) continue;
    let donorIcon: ProjectIconOverride | null = null;
    let donorIconUpdatedAt = "";
    let donorGroup: ProjectCustomGroup | null = null;
    let donorGroupUpdatedAt = "";

    for (const { project } of group.members) {
      if (
        project.projectIcon != null &&
        (donorIcon === null || project.updatedAt > donorIconUpdatedAt)
      ) {
        donorIcon = project.projectIcon;
        donorIconUpdatedAt = project.updatedAt;
      }
      if (
        project.customGroup != null &&
        (donorGroup === null || project.updatedAt > donorGroupUpdatedAt)
      ) {
        donorGroup = project.customGroup;
        donorGroupUpdatedAt = project.updatedAt;
      }
    }
    if (donorIcon === null && donorGroup === null) continue;

    for (const { project } of group.members) {
      if (
        !input.connectedEnvironmentIds.has(project.environmentId) ||
        !input.canOperateEnvironment(project.environmentId)
      ) {
        continue;
      }
      const config = input.serverConfigs.get(project.environmentId) ?? null;
      const needsIcon = donorIcon !== null && project.projectIcon == null;
      const needsGroup =
        donorGroup !== null &&
        project.customGroup == null &&
        config?.environment.capabilities.projectCustomGroups === true;
      if (!needsIcon && !needsGroup) continue;
      projectBackfills.push({
        key: `project:${project.environmentId}:${project.id}:${needsIcon ? "icon" : ""}:${needsGroup ? "group" : ""}`,
        environmentId: project.environmentId,
        projectId: project.id,
        ...(needsIcon && donorIcon !== null ? { projectIcon: donorIcon } : {}),
        ...(needsGroup && donorGroup !== null ? { customGroup: donorGroup } : {}),
      });
    }
  }

  const avatarBackfills: CrossEnvironmentAvatarBackfill[] = [];
  const avatarLocalCleanupIds: EnvironmentId[] = [];
  for (const [rawEnvironmentId, localAvatar] of Object.entries(input.localEnvironmentAvatars)) {
    const environmentId = rawEnvironmentId as EnvironmentId;
    const config = input.serverConfigs.get(environmentId) ?? null;
    if (config === null || config.environment.capabilities.environmentAvatar !== true) {
      continue;
    }
    if (config.settings.environmentAvatar !== null) {
      avatarLocalCleanupIds.push(environmentId);
      continue;
    }
    if (
      input.connectedEnvironmentIds.has(environmentId) &&
      input.canWriteSettingsEnvironment(environmentId)
    ) {
      avatarBackfills.push({
        key: `avatar:${environmentId}`,
        environmentId,
        environmentAvatar: localAvatar,
      });
    }
  }

  return {
    projectBackfills,
    avatarBackfills,
    avatarLocalCleanupIds,
  };
}
