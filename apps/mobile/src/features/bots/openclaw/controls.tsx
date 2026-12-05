import type { OpenClawToolsPanel } from "@t3tools/client-runtime/openClawChat";
import { useAtomValue } from "@effect/atom-react";
import { environmentPresentations } from "../../../state/presentation";
import { useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { View } from "react-native";
import { StackActions, useNavigation } from "@react-navigation/native";
import type { EnvironmentId, OpenClawAgentRef } from "@t3tools/contracts";
import {
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
  type AtomCommand,
} from "@t3tools/client-runtime/state/runtime";
import { AppText, AppTextInput, type AppTextInputProps } from "../../../components/ui/AppText";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { Button } from "../../../components/ui/Button";
import { selectWorkspaceDetail } from "../../layout/workspace/workspace-detail-selection";
import { useAtomCommand } from "../../../state/use-atom-command";

export type AgentRef = typeof OpenClawAgentRef.Type;
export type WorkspacePage =
  | { view: "gateway" }
  | (AgentRef & { panel?: OpenClawToolsPanel | "chats" } & (
        | { view: "agent" | "sessions" }
        | { view: "chat"; sessionKey: string; title?: string }
      ));
export type WorkspaceParams = WorkspacePage & { environmentId: string };

export function useOpenClawNavigation(env: EnvironmentId) {
  const nav = useNavigation();
  return (page: WorkspacePage) =>
    nav.dispatch(
      page.view === "gateway"
        ? StackActions.push("OpenClawWorkspace", {
            environmentId: env,
            ...page,
          } satisfies WorkspaceParams)
        : selectWorkspaceDetail({
            name: "OpenClawWorkspace",
            params: { environmentId: env, ...page },
          }),
    );
}

export function useOpenClawCommand<I, A, E>(
  env: EnvironmentId,
  command: AtomCommand<{ environmentId: EnvironmentId; input: I }, A, E>,
) {
  const gt = useGT();
  const execute = useAtomCommand(command);
  const online = useAtomValue(
    environmentPresentations.presentationAtom(env),
    (state) => state?.connection.phase === "connected",
  );
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (input: I, success?: (value: A) => void) => {
    if (pending.current) return;
    if (!online) {
      setError(gt("Environment offline"));
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    const result = await execute({ environmentId: env, input }).finally(() => {
      pending.current = false;
      setBusy(false);
    });
    if (result._tag === "Success") success?.(result.value);
    else
      setError(
        isAtomCommandOutcomeUnknown(result)
          ? gt("Connection interrupted. Check the latest state before retrying.")
          : String(squashAtomCommandFailure(result)),
      );
  };
  return { run, busy, error, online };
}

export function Notice({ text }: { text: string | null | undefined }) {
  return text ? (
    <AppText accessibilityLiveRegion="polite" className="text-sm text-foreground-muted">
      {text}
    </AppText>
  ) : null;
}

export function Loading({ error, retry }: { error: string | null; retry: () => void }) {
  const gt = useGT();
  return error ? (
    <View className="gap-2">
      <Notice text={error} />
      <Button label={gt("Retry")} onPress={retry} />
    </View>
  ) : (
    <AppActivityIndicator
      accessibilityLabel={gt("Loading…")}
      colorClassName="accent-foreground-muted"
    />
  );
}

export function Field({ label, ...props }: AppTextInputProps & { label: string }) {
  return (
    <View className="gap-1">
      <AppText className="text-sm font-t3-medium">{label}</AppText>
      <AppTextInput accessibilityLabel={label} {...props} />
    </View>
  );
}

export function Pages({
  offset,
  size,
  hasMore,
  change,
}: {
  offset: number;
  size: number;
  hasMore: boolean;
  change: (offset: number) => void;
}) {
  const gt = useGT();
  if (!offset && !hasMore) return null;
  return (
    <View className="flex-row flex-wrap gap-2">
      {offset > 0 && (
        <Button label={gt("Previous")} onPress={() => change(Math.max(0, offset - size))} />
      )}
      {hasMore && <Button label={gt("Next")} onPress={() => change(offset + size)} />}
    </View>
  );
}
