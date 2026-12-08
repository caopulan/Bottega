import { useAtomValue } from "@effect/atom-react";
import {
  createBotSourceAtom,
  type BotSourceThread,
} from "@renaissancemind/client-runtime/openClawSource";
import type { EnvironmentId, ScopedThreadRef } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";
import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { ProviderIcon } from "../../../components/ProviderIcon";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { environmentProjects } from "../../../state/projects";
import { orchestrationEnvironment } from "../../../state/orchestration";
import { serverEnvironment } from "../../../state/server";
import { environmentThreadShells } from "../../../state/threads";

const sourceAtom = createBotSourceAtom({
  threadShellAtom: environmentThreadShells.quietThreadShellAtom,
  threadRefsAtom: environmentThreadShells.threadRefsAtom,
  projectAtom: environmentProjects.projectAtom,
  threadLinkMetadata: orchestrationEnvironment.threadLinkMetadata,
  providersAtom: serverEnvironment.providersValueAtom,
});

export function BotSourceHeader({
  thread,
  viaEnvironmentId,
  hideLink,
  onOpen,
}: {
  thread: BotSourceThread;
  viaEnvironmentId: EnvironmentId;
  hideLink: boolean;
  onOpen: (thread: ScopedThreadRef & { readonly title: string | null }) => void;
}) {
  const gt = useGT();
  const source = useAtomValue(sourceAtom(thread, viaEnvironmentId));
  const { ref, project, provider } = source;
  const title = source.title || thread.title?.trim() || gt("Thread");
  const contents = (
    <>
      <View className="min-w-0 flex-1 gap-1">
        {project && (
          <View className="min-w-0 flex-row items-center gap-1.5">
            <ProjectFavicon
              environmentId={project.environmentId}
              projectTitle={project.title}
              workspaceRoot={project.workspaceRoot}
              faviconPath={project.faviconPath}
              projectIcon={project.projectIcon}
              size={15}
            />
            <AppText
              className="min-w-0 flex-1 text-xs font-t3-medium text-foreground-muted"
              numberOfLines={1}
            >
              {project.title}
            </AppText>
          </View>
        )}
        <View className="min-w-0 flex-row items-center gap-1.5">
          {provider ? (
            <ProviderIcon provider={provider.driverKind} iconUrl={provider.iconUrl} size={15} />
          ) : (
            <SymbolView
              name="bubble.left.and.bubble.right"
              size={15}
              tintColorClassName="accent-icon-muted"
            />
          )}
          <AppText className="min-w-0 flex-1 text-sm font-t3-medium" numberOfLines={1}>
            {title}
          </AppText>
        </View>
      </View>
      {ref && !hideLink && (
        <SymbolView name="arrow.up.right" size={13} tintColorClassName="accent-icon-muted" />
      )}
    </>
  );
  const className =
    "min-h-[44px] min-w-0 flex-row items-center gap-2 px-3 pt-2 pb-1.5 android:min-h-[48px]";
  return hideLink || !ref ? (
    <View className={className}>{contents}</View>
  ) : (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={gt("Open source session") + ": " + title}
      className={className + " active:bg-subtle-strong"}
      onPress={() => onOpen({ ...ref, title })}
    >
      {contents}
    </Pressable>
  );
}
