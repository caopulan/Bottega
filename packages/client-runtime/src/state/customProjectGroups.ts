import type { ProjectCustomGroup } from "@renaissancemind/contracts";

import type { EnvironmentProject } from "./models.ts";

export interface CustomProjectGroupSummary extends ProjectCustomGroup {
  readonly projects: readonly EnvironmentProject[];
}

export function buildCustomProjectGroups(
  projects: readonly EnvironmentProject[],
): readonly CustomProjectGroupSummary[] {
  const groups = new Map<
    string,
    CustomProjectGroupSummary & { readonly metadataUpdatedAt: string }
  >();
  for (const project of projects) {
    const customGroup = project.customGroup;
    if (!customGroup || project.archivedAt != null || project.isScratch) continue;
    const existing = groups.get(customGroup.id);
    if (!existing) {
      groups.set(customGroup.id, {
        ...customGroup,
        projects: [project],
        metadataUpdatedAt: project.updatedAt,
      });
      continue;
    }
    const useNewMetadata = project.updatedAt > existing.metadataUpdatedAt;
    groups.set(customGroup.id, {
      ...(useNewMetadata ? customGroup : existing),
      projects: [...existing.projects, project],
      metadataUpdatedAt: useNewMetadata ? project.updatedAt : existing.metadataUpdatedAt,
    });
  }
  return [...groups.values()].sort(
    (left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
  );
}

export function filterProjectsByCustomGroup<TProject extends EnvironmentProject>(
  projects: readonly TProject[],
  customGroupId: string | null,
): readonly TProject[] {
  if (customGroupId === null) return projects;
  return projects.filter((project) => project.customGroup?.id === customGroupId);
}
