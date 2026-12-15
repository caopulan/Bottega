// @effect-diagnostics nodeBuiltinImport:off -- The image worker and pinned HTTP connections use Node APIs.
import * as NodeCrypto from "node:crypto";
import * as NodeDnsPromises from "node:dns/promises";
import * as NodeHttp from "node:http";
import * as NodeHttps from "node:https";
import * as NodeModule from "node:module";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodeWorkerThreads from "node:worker_threads";

import {
  PRIVATE_BOT_AVATAR_JPEG_MAX_BYTES,
  type OpenClawAgentAvatar,
  type PrivateBotPushAvatar,
} from "@renaissancemind/contracts";
import { isPublicFaviconHost } from "@renaissancemind/shared/hostClassification";
import { readImageDimensions } from "@renaissancemind/shared/imageDimensions";
import { SaxesParser } from "saxes";

const MAX_INPUT_BYTES = 2 * 1024 * 1024;
const NO_AVATAR: PrivateBotPushAvatar = { kind: "none" };
const require = NodeModule.createRequire(import.meta.url);

function remember<K, V>(map: Map<K, V>, key: K, value: V) {
  map.delete(key);
  map.set(key, value);
  if (map.size > 32) map.delete(map.keys().next().value!);
  return value;
}

function boundedSvg(input: Buffer): string | undefined {
  if (input.length > 128 * 1024) return;
  const xml = input.toString("utf8").replace(/^\uFEFF?\s*<\?xml\s+[^?]*\?>/i, "");
  const parser = new SaxesParser({ xmlns: true });
  const elements = new Set(
    "svg g defs symbol use path rect circle ellipse line polyline polygon linearGradient radialGradient stop clipPath mask pattern title desc text tspan".split(
      " ",
    ),
  );
  let count = 0;
  let viewport = "";
  const reject = () => {
    throw new Error("Unsupported avatar SVG");
  };
  parser.on("doctype", reject);
  parser.on("processinginstruction", reject);
  parser.on("opentag", ({ local, uri, attributes }) => {
    if (++count > 2048 || !elements.has(local) || (uri && uri !== "http://www.w3.org/2000/svg"))
      reject();
    for (const attr of Object.values(attributes)) {
      if (attr.prefix === "xmlns" || attr.name === "xmlns") continue;
      if (attr.name === "xml:base" || /^on/i.test(attr.local)) reject();
      if (attr.local === "href") {
        if (!/^#[\w.:-]+$/u.test(attr.value)) reject();
        continue;
      }
      const value = attr.value.replace(/url\(\s*(["']?)#[\w.:-]+\1\s*\)/giu, "");
      // Only static SVG elements and local paint references go to the rasterizer.
      // External stylesheets, embedded images, CSS escapes and external resource URLs are excluded.
      if (/url\s*\(|@|\\|\/\*|(?:https?|file|data):/iu.test(value)) reject();
    }
    if (count !== 1) return;
    if (local !== "svg") reject();
    const view = attributes.viewBox?.value
      .trim()
      .split(/[\s,]+/u)
      .map(Number);
    const width = Number.parseFloat(attributes.width?.value ?? "") || view?.[2] || 96;
    const height = Number.parseFloat(attributes.height?.value ?? "") || view?.[3] || 96;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) reject();
    viewport = `0 0 ${width} ${height}`;
  });
  parser.write(xml).close();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="${viewport}">${xml}</svg>`;
}

// The native SVG rasterizer and first codec load are synchronous. Isolate both from the server event loop.
const encoderSource = `
  const { parentPort, workerData } = require("node:worker_threads");
  const { Transformer, ResizeFit } = require(workerData.codec);
  async function thumbnail() {
    const input = workerData.svg
      ? Transformer.fromSvg(workerData.svg, "#ffffff")
      : new Transformer(workerData.bytes);
    if (workerData.directory) {
      const webp = await input.rotate().resize({width: 128, height: 128, fit: ResizeFit.Inside}).webp(84);
      return webp.toString("base64");
    }
    const image = await input.rotate().resize({width: 96, height: 96, fit: ResizeFit.Inside}).png();
    const background = Transformer.fromRgbaPixels(Buffer.alloc(96 * 96 * 4, 255), 96, 96);
    const square = await background.composite(image, {}).png();
    for (const [side, quality] of [[96, 70], [80, 65], [64, 60], [48, 55], [32, 45]]) {
      const jpeg = await new Transformer(square).resize(side, side).jpeg(quality);
      if (jpeg.byteLength <= workerData.budget) return jpeg.toString("base64");
    }
  }
  thumbnail().then(data => parentPort.postMessage(data), () => parentPort.postMessage(null));
`;

interface ImageTarget<A> {
  readonly directory: boolean;
  readonly empty: A;
  readonly image: (base64: string) => A;
}

async function encode<A>(bytes: Buffer, mime: string, target: ImageTarget<A>): Promise<A> {
  const dim = readImageDimensions(bytes);
  const svg = !dim && mime === "image/svg+xml" ? boundedSvg(bytes) : undefined;
  if (!svg && (!dim || dim.width * dim.height > 16_000_000)) return target.empty;
  // The still-image codec would discard additional APNG and WebP frames.
  if (
    target.directory &&
    ((mime === "image/png" && bytes.includes("acTL")) ||
      (mime === "image/webp" && bytes.includes("ANIM")))
  )
    return target.empty;
  const worker = new NodeWorkerThreads.Worker(encoderSource, {
    eval: true,
    execArgv: [],
    workerData: {
      codec: require.resolve("@napi-rs/image"),
      bytes: svg ? undefined : bytes,
      svg,
      directory: target.directory,
      budget: PRIVATE_BOT_AVATAR_JPEG_MAX_BYTES,
    },
  });
  return new Promise((resolve) => {
    const finish = (base64?: unknown) => {
      timeout.removeEventListener("abort", expired);
      resolve(typeof base64 === "string" ? target.image(base64) : target.empty);
    };
    const timeout = AbortSignal.timeout(target.directory ? 500 : 2_000);
    const expired = () => {
      void worker.terminate();
      finish();
    };
    timeout.addEventListener("abort", expired, { once: true });
    worker.once("message", finish);
    worker.once("error", () => finish());
    worker.once("exit", () => finish());
  });
}

interface RemoteThumbnail {
  readonly href: string;
  readonly etag: string | undefined;
  readonly lastModified: string | undefined;
  readonly avatar: PrivateBotPushAvatar;
}

async function readRemote(
  initial: string,
  previous: RemoteThumbnail | undefined,
  convert: (bytes: Buffer, mime: string) => Promise<PrivateBotPushAvatar>,
): Promise<RemoteThumbnail | undefined> {
  const signal = AbortSignal.timeout(2_000);
  const own = new NodeNet.BlockList();
  for (const iface of Object.values(NodeOS.networkInterfaces())) {
    for (const item of iface ?? [])
      own.addAddress(item.address, item.family === "IPv6" ? "ipv6" : "ipv4");
  }
  const isAllowed = (address: string, family: number) =>
    isPublicFaviconHost(address) && !own.check(address, family === 6 ? "ipv6" : "ipv4");
  // Only the already-verified DNS answers may reach the actual HTTP/TLS socket.
  const lookup: NodeNet.LookupFunction = (host, options, callback) => {
    void NodeDnsPromises.lookup(host, { all: true, verbatim: true }).then(
      (addresses) => {
        if (
          !addresses.length ||
          addresses.some(({ address, family }) => !isAllowed(address, family))
        ) {
          callback(new Error("Avatar host is not public"), "");
        } else if (options.all) {
          callback(null, addresses);
        } else {
          callback(null, addresses[0]!.address, addresses[0]!.family);
        }
      },
      () => callback(new Error("Avatar host could not be resolved"), ""),
    );
  };
  let url = new URL(initial);
  for (let hop = 0; hop <= 3; hop++) {
    const secure = url.protocol === "https:";
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (
      (!secure && url.protocol !== "http:") ||
      url.username ||
      url.password ||
      !isPublicFaviconHost(host)
    )
      return;
    const family = NodeNet.isIP(host);
    if (family && !isAllowed(host, family)) return;
    const headers: Record<string, string> = {
      host: url.host,
      accept: "image/*",
      "accept-encoding": "identity",
    };
    if (previous?.href === url.href) {
      if (previous.etag) headers["if-none-match"] = previous.etag;
      if (previous.lastModified) headers["if-modified-since"] = previous.lastModified;
    }
    const response = await new Promise<NodeHttp.IncomingMessage>((resolve, reject) =>
      (secure ? NodeHttps.get : NodeHttp.get)(
        url,
        { headers, lookup, signal, agent: false },
        resolve,
      ).once("error", reject),
    );
    try {
      if (response.statusCode === 304 && previous?.href === url.href) return previous;
      if (
        [301, 302, 303, 307, 308].includes(response.statusCode ?? 0) &&
        response.headers.location
      ) {
        const redirected = new URL(response.headers.location, url);
        if (secure && redirected.protocol !== "https:") return;
        url = redirected;
        continue;
      }
      if (
        response.statusCode !== 200 ||
        Number(response.headers["content-length"]) > MAX_INPUT_BYTES
      )
        return;
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of response) {
        const data = Buffer.from(chunk);
        size += data.length;
        if (size > MAX_INPUT_BYTES) return;
        chunks.push(data);
      }
      const mime = response.headers["content-type"]?.split(";")[0]?.toLowerCase() ?? "";
      const avatar = await convert(Buffer.concat(chunks, size), mime);
      return {
        href: url.href,
        etag: response.headers.etag,
        lastModified: response.headers["last-modified"],
        avatar,
      };
    } finally {
      response.destroy();
    }
  }
}

function makeImageEncoder<A>(target: ImageTarget<A>) {
  const contents = new Map<string, Promise<A>>();
  let busy = 0;
  const waiting: Array<() => void> = [];
  const render = async (bytes: Buffer, mime: string): Promise<A> => {
    if (busy >= 2) {
      if (waiting.length >= 8) return target.empty;
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      busy++;
    }
    try {
      return await encode(bytes, mime, target);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else busy--;
    }
  };
  const encodeBytes = (bytes: Buffer, mime: string): Promise<A> => {
    if (bytes.length === 0 || bytes.length > MAX_INPUT_BYTES) return Promise.resolve(target.empty);
    const digest = NodeCrypto.createHash("sha256").update(bytes).digest("base64url");
    const cached = contents.get(digest);
    if (cached) return cached;
    const result = render(bytes, mime)
      .catch(() => target.empty)
      .then((avatar) => {
        if (avatar === target.empty && contents.get(digest) === result) contents.delete(digest);
        return avatar;
      });
    return remember(contents, digest, result);
  };
  const encodeDataUrl = (uri: string): Promise<A> => {
    if (uri.length > Math.ceil(MAX_INPUT_BYTES / 3) * 4 + 64) return Promise.resolve(target.empty);
    const comma = uri.indexOf(",");
    if (comma < 0) return Promise.resolve(target.empty);
    const meta = /^data:(image\/(?:png|jpeg|gif|webp|svg\+xml));base64$/i.exec(uri.slice(0, comma));
    if (!meta) return Promise.resolve(target.empty);
    const bytes = Buffer.from(uri.slice(comma + 1), "base64");
    return bytes.length <= MAX_INPUT_BYTES
      ? encodeBytes(bytes, meta[1]!.toLowerCase())
      : Promise.resolve(target.empty);
  };
  return { encodeBytes, encodeDataUrl };
}

export function makePushImageEncoder() {
  return makeImageEncoder<PrivateBotPushAvatar>({
    directory: false,
    empty: NO_AVATAR,
    image: (jpegBase64) => ({ kind: "image", jpegBase64 }),
  });
}

export function makeDirectoryAvatarResolver() {
  const { encodeDataUrl } = makeImageEncoder<OpenClawAgentAvatar | undefined>({
    directory: true,
    empty: undefined,
    image: (base64) => ({ kind: "image", url: "data:image/webp;base64," + base64 }),
  });
  return async (avatar: OpenClawAgentAvatar | undefined) => {
    if (
      avatar?.kind !== "image" ||
      avatar.url.length <= 32 * 1024 ||
      !/^data:image\/(?:png|jpeg|webp);base64,/i.test(avatar.url)
    )
      return avatar;
    const thumbnail = await encodeDataUrl(avatar.url);
    return thumbnail?.kind === "image" && thumbnail.url.length < avatar.url.length
      ? thumbnail
      : avatar;
  };
}

export function makeBotPushAvatarResolver() {
  const { encodeBytes: convert, encodeDataUrl } = makePushImageEncoder();
  const remote = new Map<string, RemoteThumbnail>();
  const loading = new Map<string, Promise<PrivateBotPushAvatar>>();
  return async (source: OpenClawAgentAvatar | undefined): Promise<PrivateBotPushAvatar> => {
    if (!source) return NO_AVATAR;
    if (source.kind === "text") return source;
    const uri = source.url;
    if (uri.startsWith("data:")) return encodeDataUrl(uri);
    if (uri.length > 8192) return NO_AVATAR;
    const running = loading.get(uri);
    if (running) return running;
    if (loading.size >= 4) return NO_AVATAR;
    const promise = readRemote(uri, remote.get(uri), convert)
      .then((result) => {
        if (result?.avatar.kind === "image") return remember(remote, uri, result).avatar;
        remote.delete(uri);
        return NO_AVATAR;
      })
      .catch(() => NO_AVATAR)
      .finally(() => loading.delete(uri));
    loading.set(uri, promise);
    return promise;
  };
}
