import type {
  OpenClawWorkspacePage as WorkspacePage,
  OpenClawWorkspaceParams as WorkspaceParams,
} from "../../../lib/openClawLocation";
export type { OpenClawWorkspaceParams as WorkspaceParams } from "../../../lib/openClawLocation";
import { useAtomValue } from "@effect/atom-react";
import {
  unifiedConnectionStatus,
  type EnvironmentConnectionPresentation,
} from "@renaissancemind/client-runtime/connection";
import { environmentPresentations } from "../../../state/presentation";
import { useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { View } from "react-native";
import { StackActions, useNavigation } from "@react-navigation/native";
import type { EnvironmentId, OpenClawAgentRef } from "@renaissancemind/contracts";
import {
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
  type AtomCommand,
} from "@renaissancemind/client-runtime/state/runtime";
import { AppText, AppTextInput, type AppTextInputProps } from "../../../components/ui/AppText";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { Button } from "../../../components/ui/Button";
import { useSelectWorkspaceDetail } from "../../layout/workspace/useSelectWorkspaceDetail";
import { useAtomCommand } from "../../../state/use-atom-command";

export type AgentRef = typeof OpenClawAgentRef.Type;
export function useOpenClawNavigation(env: EnvironmentId) {
  const nav = useNavigation();
  const selectDetail = useSelectWorkspaceDetail();
  return (page: WorkspacePage) => {
    if (page.view === "gateway" || page.view === "new-agent" || page.view === "new-room") {
      nav.dispatch(
        StackActions.push("OpenClawWorkspace", {
          environmentId: env,
          ...page,
        } satisfies WorkspaceParams),
      );
    } else {
      selectDetail({ name: "OpenClawWorkspace", params: { environmentId: env, ...page } });
    }
  };
}

const OFFLINE_CONNECTION: EnvironmentConnectionPresentation = {
  phase: "offline",
  error: null,
  traceId: null,
};

export function useOpenClawCommand<I, A, E>(
  env: EnvironmentId,
  command: AtomCommand<{ environmentId: EnvironmentId; input: I }, A, E>,
) {
  const gt = useGT();
  const m = useMessages();
  const execute = useAtomCommand(command);
  const connection = useAtomValue(
    environmentPresentations.presentationAtom(env),
    (state) => state?.connection ?? OFFLINE_CONNECTION,
  );
  const online = connection.phase === "connected";
  const statusLabel = unifiedConnectionStatus({ connection, resolve: m }).label;
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (input: I, success?: (value: A) => void) => {
    if (pending.current) return;
    if (!online) {
      setError(statusLabel);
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
  return { run, busy, error, online, connection, statusLabel };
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
