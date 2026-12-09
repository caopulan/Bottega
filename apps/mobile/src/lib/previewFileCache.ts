import type { EnvironmentId } from "@renaissancemind/contracts";
import type { Directory, File } from "expo-file-system";

const CACHE_NAME = "t3-preview-originals";
const MAX_BYTES_PER_ENVIRONMENT = 64 * 1024 * 1024;
const MAX_FILES_PER_ENVIRONMENT = 64;
const readers = new Map<string, number>();
const deferredTrims = new Set<string>();
const writes = new Set<{ environmentId: EnvironmentId; cleared: boolean }>();

async function digest(value: string) {
  const { CryptoDigestAlgorithm, digestStringAsync } = await import("expo-crypto");
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, value);
}

async function cacheDirectory(environmentId?: EnvironmentId) {
  const { Directory, Paths } = await import("expo-file-system");
  const root = new Directory(Paths.cache, CACHE_NAME);
  return environmentId === undefined ? root : new Directory(root, await digest(environmentId));
}

export async function clearPreviewFileCache(environmentId?: EnvironmentId) {
  for (const write of writes) {
    if (environmentId === undefined || environmentId === write.environmentId) write.cleared = true;
  }
  const directory = await cacheDirectory(environmentId);
  if (directory.exists) directory.delete();
}

export async function previewFileCacheUsage(environmentId: EnvironmentId) {
  const directory = await cacheDirectory(environmentId);
  if (!directory.exists) return null;
  const count = directory.list().length;
  return count > 0
    ? {
        environmentId,
        kind: "preview-file" as const,
        recordCount: count,
        payloadBytes: directory.size ?? 0,
      }
    : null;
}

function retain(file: File, onRelease: () => void) {
  const { uri } = file;
  readers.set(uri, (readers.get(uri) ?? 0) + 1);
  return {
    uri,
    dispose: () => {
      const count = readers.get(uri) ?? 0;
      if (count <= 1) {
        readers.delete(uri);
        onRelease();
      } else readers.set(uri, count - 1);
    },
  };
}

function trim(directory: Directory, FileClass: typeof File) {
  deferredTrims.delete(directory.uri);
  try {
    if (!directory.exists) return;
    const entries = directory.list();
    let bytes = directory.size ?? 0;
    let count = entries.length;
    if (bytes <= MAX_BYTES_PER_ENVIRONMENT && count <= MAX_FILES_PER_ENVIRONMENT) return;
    const files = entries
      .filter((entry): entry is File => entry instanceof FileClass && !readers.has(entry.uri))
      .map((file) => ({ file, info: file.info() }))
      .sort((a, b) => (a.info.modificationTime ?? 0) - (b.info.modificationTime ?? 0));
    for (const { file, info } of files) {
      file.delete();
      bytes -= info.size ?? 0;
      count--;
      if (bytes <= MAX_BYTES_PER_ENVIRONMENT && count <= MAX_FILES_PER_ENVIRONMENT) return;
    }
    deferredTrims.add(directory.uri);
  } catch (cause) {
    console.warn("[preview-files] could not trim cached originals", cause);
  }
}

export async function cachedPreviewImageUri(key: string): Promise<string | null> {
  const { Image } = await import("expo-image");
  const path = await Image.getCachePathAsync(key).catch(() => null);
  return path === null ? null : path.startsWith("file:") ? path : `file://${path}`;
}

export async function openPreviewFile(input: {
  readonly environmentId: EnvironmentId;
  readonly key: string;
  readonly image: boolean;
  readonly url: () => Promise<string>;
  readonly name: string;
  readonly mimeType: string;
  readonly signal: AbortSignal;
  readonly downloadOnMiss: boolean;
}) {
  if (input.image) {
    const uri = await cachedPreviewImageUri(input.key);
    if (uri !== null) return { uri };
  }

  const write = { environmentId: input.environmentId, cleared: false };
  writes.add(write);
  try {
    const [{ File }, directory, name] = await Promise.all([
      import("expo-file-system"),
      cacheDirectory(input.environmentId),
      digest(input.key),
    ]);
    if (input.signal.aborted) return null;
    const target = new File(directory, name);
    const retainTarget = () =>
      retain(target, () => {
        if (deferredTrims.has(directory.uri)) trim(directory, File);
      });
    if (target.exists && !write.cleared) return retainTarget();
    const url = await input.url();
    if (!input.downloadOnMiss) return { uri: url };

    const { downloadAttachmentForPreview } = await import("./attachmentDownload");
    const temporary = await downloadAttachmentForPreview({
      url,
      attachment: { name: input.name, mimeType: input.mimeType },
      signal: input.signal,
    });
    if (temporary === null) return null;
    const file = new File(temporary.uri);
    if (write.cleared || file.size > MAX_BYTES_PER_ENVIRONMENT) return temporary;
    // Only completed downloads move into the cache. Concurrent opens can publish the same bytes.
    try {
      directory.create({ idempotent: true, intermediates: true });
      if (!target.exists) await file.move(target);
    } catch (cause) {
      if (!target.exists && file.exists) return temporary;
      if (!target.exists) {
        temporary.dispose();
        throw cause;
      }
    }
    temporary.dispose();
    if (write.cleared || input.signal.aborted) return null;
    const result = retainTarget();
    trim(directory, File);
    return result;
  } finally {
    writes.delete(write);
  }
}
