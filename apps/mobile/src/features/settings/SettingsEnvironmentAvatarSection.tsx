import { useAtomValue } from "@effect/atom-react";
import {
  AuthSettingsWriteScope,
  EnvironmentAvatar,
  type EnvironmentId,
  withEnvironmentAvatar,
} from "@renaissancemind/contracts";
import { AsyncResult } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react-native";
import { useState } from "react";

import { EnvironmentAvatarIcon, useEnvironmentAvatar } from "../../components/EnvironmentAvatar";
import { AppText as Text } from "../../components/ui/AppText";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListChoiceRow } from "../../components/ui/ListChoiceRow";
import { beginForegroundHandoff } from "../../lib/foreground-handoff";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { connectedEnvironmentIdsAtom } from "../../state/presentation";
import { environmentServerConfigsAtom, serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "./components/SettingsSection";

const isEnvironmentAvatar = Schema.is(EnvironmentAvatar);

async function pickAvatarImage(): Promise<EnvironmentAvatar | null> {
  const { launchImageLibraryAsync } = await import("expo-image-picker");
  const endHandoff = beginForegroundHandoff();
  const result = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    shouldDownloadFromNetwork: true,
  }).finally(endHandoff);
  const asset = result.assets?.[0];
  if (!asset) return null;
  const { ImageManipulator, SaveFormat } = await import("expo-image-manipulator");
  const { File } = await import("expo-file-system");
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > 96 || asset.width <= 0 || asset.height <= 0) {
    context.resize(asset.width >= asset.height ? { width: 96 } : { height: 96 });
  }
  const image = await context.renderAsync().finally(() => context.release());
  try {
    const saved = await image.saveAsync({ format: SaveFormat.PNG, base64: true });
    const file = new File(saved.uri);
    if (file.exists) file.delete();
    const avatar = { kind: "image", dataUrl: `data:image/png;base64,${saved.base64 ?? ""}` };
    if (!isEnvironmentAvatar(avatar)) throw new Error("Invalid avatar image.");
    return avatar;
  } finally {
    image.release();
  }
}

export function SettingsEnvironmentAvatarSection(props: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const save = useAtomCommand(saveMobilePreferences);
  const serverConfig = useAtomValue(environmentServerConfigsAtom).get(props.environmentId) ?? null;
  const connectedIds = useAtomValue(connectedEnvironmentIdsAtom);
  const canWriteServerSettings = useEnvironmentScope(props.environmentId, AuthSettingsWriteScope);
  const updateServerSettings = useAtomCommand(serverEnvironment.updateSettings, {
    reportFailure: false,
  });
  const canSyncToServer =
    connectedIds.includes(props.environmentId) &&
    serverConfig?.environment.capabilities.environmentAvatar === true &&
    canWriteServerSettings;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useEnvironmentAvatar(props.environmentId);
  const disabled = busy || !AsyncResult.isSuccess(preferences);

  async function select(avatar: EnvironmentAvatar | null) {
    if (canSyncToServer) {
      const serverResult = await updateServerSettings({
        environmentId: props.environmentId,
        input: { patch: { environmentAvatar: avatar } },
      });
      if (AsyncResult.isFailure(serverResult)) throw new Error("Could not save avatar.");
      if (
        AsyncResult.isSuccess(preferences) &&
        Object.hasOwn(preferences.value.environmentAvatars ?? {}, props.environmentId)
      ) {
        await save({
          transform: (settings) => ({
            environmentAvatars: withEnvironmentAvatar(
              settings.environmentAvatars ?? {},
              props.environmentId,
              null,
            ),
          }),
        });
      }
      return;
    }
    const result = await save({
      transform: (settings) => ({
        environmentAvatars: withEnvironmentAvatar(
          settings.environmentAvatars ?? {},
          props.environmentId,
          avatar,
        ),
      }),
    });
    if (AsyncResult.isFailure(result)) throw new Error("Could not save avatar.");
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError(gt("Could not save the environment avatar."));
    }
    setBusy(false);
  }

  return (
    <SettingsSection title={gt("Environment avatar")}>
      <ListChoiceRow
        label={gt("None")}
        selected={current === null}
        disabled={disabled}
        onPress={() => void run(() => select(null))}
      />
      <ListChoiceRow
        label="Windows"
        leading={<EnvironmentAvatarIcon avatar={{ kind: "windows" }} size={20} />}
        selected={current?.kind === "windows"}
        separated
        disabled={disabled}
        onPress={() => void run(() => select({ kind: "windows" }))}
      />
      <ListActionRow
        label={current?.kind === "image" ? gt("Replace image") : gt("Upload image")}
        leading={
          current?.kind === "image" ? (
            <EnvironmentAvatarIcon avatar={current} size={20} />
          ) : undefined
        }
        disabled={disabled}
        onPress={() =>
          void run(async () => {
            const avatar = await pickAvatarImage();
            if (avatar) await select(avatar);
          })
        }
      />
      {error ? <Text className="px-4 py-2 text-sm text-danger-foreground">{error}</Text> : null}
    </SettingsSection>
  );
}
