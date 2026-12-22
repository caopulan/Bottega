import { resolveFilesystemReadAccess } from "@renaissancemind/client-runtime/state/filesystem";
import { useEnvironmentPresentation } from "../state/presentation";
import { useEnvironmentQuery } from "../state/query";
import { resolveMobileMarkdownMediaSource } from "../lib/markdownMediaSource";
import { assetContentCacheKey } from "../lib/assetImageSource";
import { cachedPreviewImageUri } from "../lib/previewFileCache";
import { resolveAssetUrl } from "@renaissancemind/client-runtime/state/assets";
import type { EnvironmentId, ThreadId } from "@renaissancemind/contracts";
import type { MarkdownImageSourceResolver } from "./SelectableMarkdownText.types";
import { normalizeNativeMarkdownUrl } from "../lib/markdownLinks";
import { useCallback } from "react";
import * as Option from "effect/Option";

import { m } from "../i18n/messages";
import { assetEnvironment } from "../state/assets";
import { environmentSession, usePreparedConnection } from "../state/session";
import { useAtomQueryRunner } from "../state/use-atom-query-runner";

export function useMarkdownImageSource(props: {
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly workspaceRoot: string | null;
  readonly captured?: boolean;
}): MarkdownImageSourceResolver {
  const { environmentId, threadId, workspaceRoot, captured } = props;
  const connection = usePreparedConnection(environmentId);
  const environment = useEnvironmentPresentation(environmentId);
  const connectionPhase = environment.presentation?.connection.phase;
  const session = useEnvironmentQuery(
    environmentId !== null ? environmentSession.sessionStateAtom(environmentId) : null,
  );
  const fileAccess = resolveFilesystemReadAccess(
    {
      isCatalogReady: environment.isReady,
      connection: environment.presentation?.connection ?? null,
      session: session.data,
      sessionError: session.error,
    },
    m,
  );
  const httpBaseUrl = Option.isSome(connection) ? connection.value.httpBaseUrl : null;
  const createUrl = useAtomQueryRunner(assetEnvironment.createUrl, { reportFailure: false });
  return useCallback(
    async (image) => {
      const media = resolveMobileMarkdownMediaSource(image.href, {
        threadId: threadId ?? undefined,
        workspaceRoot,
        imageEmbed: true,
      });
      if (media?.access === "direct") return { uri: normalizeNativeMarkdownUrl(media.uri) };
      if (
        captured ||
        environmentId === null ||
        !fileAccess.canReadFiles ||
        media === null ||
        media.access === "unavailable" ||
        httpBaseUrl === null ||
        connectionPhase === "offline" ||
        connectionPhase === "error" ||
        connectionPhase === "unsupported" ||
        connectionPhase === "reconnecting"
      )
        throw new Error("Markdown image is unavailable");
      const result = await createUrl({ environmentId, input: { resource: media.resource } });
      if (result._tag !== "Success") throw new Error("Could not authorize Markdown image");
      const uri = resolveAssetUrl(httpBaseUrl, result.value.relativeUrl);
      if (uri === null) throw new Error("Markdown image URL is invalid");
      const key = assetContentCacheKey(environmentId, media.resource, result.value.fileRevision);
      const cached = key === undefined ? null : await cachedPreviewImageUri(key);
      return { uri: (cached ?? uri) + media.srcFragment };
    },
    [
      captured,
      fileAccess.canReadFiles,
      connectionPhase,
      createUrl,
      environmentId,
      httpBaseUrl,
      threadId,
      workspaceRoot,
    ],
  );
}
