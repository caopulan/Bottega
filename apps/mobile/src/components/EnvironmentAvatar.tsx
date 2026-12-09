import { useAtomValue } from "@effect/atom-react";
import {
  configuredEnvironmentAvatars,
  mergeEnvironmentAvatars,
  type EnvironmentAvatar,
  type EnvironmentAvatars,
  type EnvironmentId,
} from "@renaissancemind/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { Image } from "expo-image";
import type { ReactNode } from "react";
import { View } from "react-native";
import { Path, Svg } from "react-native-svg";

import { mobilePreferencesAtom } from "../state/preferences";
import { environmentServerConfigsAtom } from "../state/server";

const EMPTY_AVATARS: EnvironmentAvatars = {};
const environmentAvatarsAtom = Atom.make((get) => {
  const preferences = get(mobilePreferencesAtom);
  const localAvatars = AsyncResult.isSuccess(preferences)
    ? (preferences.value.environmentAvatars ?? EMPTY_AVATARS)
    : EMPTY_AVATARS;
  return mergeEnvironmentAvatars(get(environmentServerConfigsAtom), localAvatars);
});

const environmentAvatarAtom = Atom.family((environmentId: EnvironmentId | null) =>
  Atom.make((get) =>
    environmentId === null ? null : (get(environmentAvatarsAtom)[environmentId] ?? null),
  ),
);

export function useEnvironmentAvatar(environmentId: EnvironmentId | null) {
  return useAtomValue(environmentAvatarAtom(environmentId));
}

export function EnvironmentAvatarIcon(props: {
  readonly avatar: EnvironmentAvatar;
  readonly size: number;
}) {
  if (props.avatar.kind === "windows") {
    return (
      <Svg viewBox="0 0 24 24" width={props.size} height={props.size}>
        <Path fill="#0078d4" d="M0 0h11v11H0zM13 0h11v11H13zM0 13h11v11H0zM13 13h11v11H13z" />
      </Svg>
    );
  }
  return (
    <Image
      source={{ uri: props.avatar.dataUrl }}
      contentFit="contain"
      style={{ width: props.size, height: props.size, borderRadius: props.size * 0.2 }}
    />
  );
}

export function EnvironmentAvatarOverlay(props: {
  readonly avatars: readonly { environmentId: EnvironmentId; avatar: EnvironmentAvatar }[];
  readonly children: ReactNode;
}) {
  if (props.avatars.length === 0) return props.children;
  return (
    <View className="relative shrink-0">
      {props.children}
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute -right-0.5 -bottom-0.5 z-10 flex-row items-center"
      >
        {props.avatars.map(({ environmentId, avatar }, index) => (
          <View
            key={environmentId}
            testID={`environment-avatar-${environmentId}`}
            className="items-center justify-center rounded-[3px] border border-screen bg-white"
            style={{ width: 12, height: 12, marginLeft: index === 0 ? 0 : -4 }}
          >
            <EnvironmentAvatarIcon avatar={avatar} size={8} />
          </View>
        ))}
      </View>
    </View>
  );
}

export function ProjectEnvironmentAvatarOverlay(props: {
  readonly environmentIds: readonly EnvironmentId[];
  readonly children: ReactNode;
}) {
  const avatars = useAtomValue(environmentAvatarsAtom);
  return (
    <EnvironmentAvatarOverlay avatars={configuredEnvironmentAvatars(avatars, props.environmentIds)}>
      {props.children}
    </EnvironmentAvatarOverlay>
  );
}
