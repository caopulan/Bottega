import type { OpenClawAgentAvatar as Avatar } from "@renaissancemind/contracts";
import { requireOptionalNativeModule } from "expo";
import { Image, type ImageRef } from "expo-image";
import { useEffect, useState } from "react";

import { OpenClawAgentAvatar } from "./OpenClawAgentAvatar";

type AvatarTarget = { environmentId: string; bindingId: string; agentId: string };

async function cacheNotificationAvatar(
  target: AvatarTarget,
  uri: string | undefined,
  signal: AbortSignal,
) {
  const native = requireOptionalNativeModule<{
    setBotNotificationAvatar?: (
      environment: string,
      binding: string,
      agent: string,
      image: ImageRef | null,
    ) => Promise<void>;
  }>("T3PrivatePush");
  if (!native?.setBotNotificationAvatar) return;
  if (!uri) {
    await native.setBotNotificationAvatar(
      target.environmentId,
      target.bindingId,
      target.agentId,
      null,
    );
    return;
  }
  // The directory already loads this image. Only use cached or inline data for notifications.
  const image =
    (await Image.readFromCacheAsync(uri)) ??
    (uri.startsWith("data:image/") && !signal.aborted
      ? await Image.loadAsync(uri, { maxWidth: 160, maxHeight: 160 })
      : null);
  if (!image) return;
  try {
    if (!signal.aborted) {
      await native.setBotNotificationAvatar(
        target.environmentId,
        target.bindingId,
        target.agentId,
        image,
      );
    }
  } finally {
    image.release();
  }
}

export function OpenClawDirectoryAvatar({
  environmentId,
  bindingId,
  agentId,
  avatar,
  name,
  size,
  enabled,
}: AvatarTarget & {
  readonly avatar: Avatar | undefined;
  readonly name: string;
  readonly size: number;
  readonly enabled: boolean;
}) {
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const imageUrl = avatar?.kind === "image" ? avatar.url : undefined;
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- share directory artwork with the iOS notification extension
  useEffect(() => {
    if (!enabled || (imageUrl && imageUrl !== loadedUrl)) return;
    const controller = new AbortController();
    void cacheNotificationAvatar(
      { environmentId, bindingId, agentId },
      imageUrl,
      controller.signal,
    ).catch(() => {});
    return () => controller.abort();
  }, [environmentId, bindingId, agentId, imageUrl, loadedUrl, enabled]);

  return (
    <OpenClawAgentAvatar
      avatar={avatar}
      name={name}
      identity={agentId}
      size={size}
      onImageLoad={setLoadedUrl}
    />
  );
}
