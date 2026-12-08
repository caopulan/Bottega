import type { CustomProjectGroupSummary } from "@renaissancemind/client-runtime/state/custom-project-groups";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@renaissancemind/client-runtime/state/shell";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { ProjectFavicon } from "../../components/ProjectFavicon";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { resolveThreadListV2RowStatus, threadHasUnseenCompletion } from "../threads/threadListV2";

interface StatusCounts {
  attention: number;
  failed: number;
  working: number;
  done: number;
}

const EMPTY_COUNTS: StatusCounts = { attention: 0, failed: 0, working: 0, done: 0 };
const BADGE_CLASS = {
  attention: "bg-warning",
  failed: "bg-error",
  working: "bg-info",
  done: "bg-success",
} as const;

function statusKind(thread: EnvironmentThreadShell): keyof StatusCounts | null {
  const status = resolveThreadListV2RowStatus(thread);
  if (["approval", "input", "request", "limited"].includes(status)) return "attention";
  if (status === "failed") return "failed";
  if (status === "working" || status === "waiting") return "working";
  return threadHasUnseenCompletion(thread) ? "done" : null;
}

function badgeOf(counts: StatusCounts) {
  for (const kind of ["attention", "failed", "working", "done"] as const) {
    if (counts[kind] > 0) return { kind, count: counts[kind] };
  }
  return null;
}

export function CustomProjectGroupFilter({
  groups,
  projects,
  threads,
  selectedGroupId,
  onSelect,
}: {
  readonly groups: readonly CustomProjectGroupSummary[];
  readonly projects: readonly EnvironmentProject[];
  readonly threads: readonly EnvironmentThreadShell[];
  readonly selectedGroupId: string | null;
  readonly onSelect: (groupId: string | null) => void;
}) {
  const gt = useGT();
  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const countsByGroupId = new Map<string, StatusCounts>();
  const allCounts = { ...EMPTY_COUNTS };
  for (const thread of threads) {
    if (thread.archivedAt !== null || thread.settledOverride === "settled") continue;
    const kind = statusKind(thread);
    if (!kind) continue;
    allCounts[kind] += 1;
    const groupId = projectByKey.get(`${thread.environmentId}:${thread.projectId}`)?.customGroup
      ?.id;
    if (!groupId) continue;
    const counts = countsByGroupId.get(groupId) ?? { ...EMPTY_COUNTS };
    counts[kind] += 1;
    countsByGroupId.set(groupId, counts);
  }

  const renderTag = (
    id: string | null,
    name: string,
    counts: StatusCounts,
    group?: CustomProjectGroupSummary,
  ) => {
    const selected = id === selectedGroupId;
    const badge = badgeOf(counts);
    return (
      <Pressable
        key={id ?? "all"}
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityState={{ selected }}
        onPress={() => onSelect(id)}
        className={`relative h-7 flex-row items-center gap-1.5 self-start rounded-full border px-2.5 ${
          selected ? "border-primary bg-primary/10" : "border-border bg-card"
        }`}
      >
        {group ? (
          <ProjectFavicon
            environmentId={group.projects[0]!.environmentId}
            projectTitle={group.name}
            projectIcon={group.icon}
            size={12}
          />
        ) : (
          <SymbolView name="square.grid.2x2" size={12} type="monochrome" />
        )}
        <Text
          numberOfLines={1}
          className={`max-w-32 text-xs ${selected ? "text-foreground" : "text-foreground-muted"}`}
        >
          {name}
        </Text>
        {badge ? (
          <View
            className={`absolute -right-1 -top-1 h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 ${BADGE_CLASS[badge.kind]}`}
          >
            <Text allowFontScaling={false} className="text-[8px] leading-3 text-white">
              {badge.count > 99 ? "99+" : badge.count}
            </Text>
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <NativeScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="flex-row items-center gap-1.5 px-3 py-1.5"
    >
      {renderTag(null, gt("All", { $context: "project group filter" }), allCounts)}
      {groups.map((group) =>
        renderTag(group.id, group.name, countsByGroupId.get(group.id) ?? EMPTY_COUNTS, group),
      )}
    </NativeScrollView>
  );
}
