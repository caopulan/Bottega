// The paired T3 host owns HTTP grants and native downloads. The guest keeps only scoped asset paths.
let call;
const artifactReaders = new WeakMap();
export function bindFileTransfer(send) {
  call = send;
}
export function isHttpArtifactDownloadUrl(path) {
  return typeof path === "string" && /^\/api\/assets\/[\w-]+\.[\w-]+\/[^/?#]+$/.test(path);
}
export async function downloadSessionFile(state, params, signal) {
  const result = await state.client.request("sessions.files.download", params);
  signal.throwIfAborted();
  return result;
}
export async function readFileResponse(path, init) {
  if (!isHttpArtifactDownloadUrl(path)) return fetch(path, init);
  const { bytes, mimeType } = await call("filePreview", { path });
  init?.signal?.throwIfAborted();
  return new Response(
    Uint8Array.from(atob(bytes), (value) => value.charCodeAt(0)),
    {
      headers: { "Content-Type": mimeType },
    },
  );
}
export async function downloadArtifact(state, params, signal, options) {
  const result = await state.client.request("artifacts.download", params);
  signal?.throwIfAborted();
  if (!isHttpArtifactDownloadUrl(result?.url)) return result;
  const mime = result.artifact.mimeType ?? "";
  const binaryPreview = options?.readBinary || /^(?:image\/|text\/|application\/json)/.test(mime);
  const preview = binaryPreview
    ? { ...result, blob: await (await readFileResponse(result.url, { signal })).blob() }
    : result;
  artifactReaders.set(preview, async (readSignal) => {
    if (!state.connected) return null;
    const fresh = await state.client.request("artifacts.download", params);
    readSignal.throwIfAborted();
    return isHttpArtifactDownloadUrl(fresh?.url)
      ? { url: fresh.url, filename: fresh.artifact.title }
      : null;
  });
  return preview;
}
export async function resolveArtifactDownloadSource(state, params, signal) {
  const result = await downloadArtifact(state, params, signal);
  return result?.blob
    ? { url: result.url, blob: result.blob, expiresAt: result.expiresAt }
    : result;
}
export function saveOriginal(path, filename) {
  return call("fileSave", { path, filename });
}

export function renewArtifactFile(result, signal) {
  return artifactReaders.get(result)?.(signal) ?? null;
}
