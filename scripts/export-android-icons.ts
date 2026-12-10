#!/usr/bin/env node

// Android masks a 72dp safe area inside 108dp; full-bleed backgrounds and a separate wordmark avoid double silhouettes/cropping.

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import sharp from "sharp";

type IconVariant = "dev" | "nightly" | "prod";

const COMPOSER_CANVAS_PT = 1024;
const canvasSvg = (size: number, inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">${inner}</svg>`;

const ADAPTIVE_CANVAS = 432;
const SPLASH_CANVAS = 1152;
const OUTPUT_DIRECTORY = "apps/mobile/assets";
const BACKGROUNDS = { dev: "#1f3d61", nightly: "#382952", prod: "#000000" } as const;

export class AndroidIconRenderError extends Schema.TaggedError<AndroidIconRenderError>()(
  "AndroidIconRenderError",
  { layer: Schema.String, cause: Schema.Defect() },
) {}

const rasterize = (layer: string, svg: string, width: number, height = width) =>
  Effect.tryPromise({
    try: () => sharp(Buffer.from(svg), { density: 300 }).resize(width, height).png().toBuffer(),
    catch: (cause) => new AndroidIconRenderError({ layer, cause }),
  });

const composite = (
  layer: string,
  base: Buffer,
  overlays: ReadonlyArray<{ input: Buffer; left?: number; top?: number }>,
) =>
  Effect.tryPromise({
    try: () =>
      sharp(base)
        .composite([...overlays])
        .png()
        .toBuffer(),
    catch: (cause) => new AndroidIconRenderError({ layer, cause }),
  });

const solidCanvas = (layer: string, size: number, background: string) =>
  Effect.tryPromise({
    try: () =>
      sharp({ create: { width: size, height: size, channels: 4, background } })
        .png()
        .toBuffer(),
    catch: (cause) => new AndroidIconRenderError({ layer, cause }),
  });

const readLayerSource = Effect.fn("androidIcons.readLayerSource")(function* (
  repositoryRoot: string,
  variant: IconVariant,
  file: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.readFileString(
    path.join(repositoryRoot, "assets", variant, "app-icon.icon", "Assets", file),
  );
});

const renderTerminal = Effect.fn("androidIcons.renderTerminal")(function* (
  repositoryRoot: string,
  size: number,
  monochrome = false,
) {
  const source = yield* readLayerSource(repositoryRoot, "prod", "terminal.svg");
  // The launcher crops a 108dp layer to a 72dp mask. Keep the keyboard corners inside it.
  const scale = (size * 0.7) / COMPOSER_CANVAS_PT;
  const inset = (size - COMPOSER_CANVAS_PT * scale) / 2;
  const transform = `translate(${inset} ${inset}) scale(${scale})`;
  const terminal = `<g transform="${transform}">${source}</g>`;
  // Android tints the alpha mask. Let the dark display cut through around the bright eyes.
  const mask = `<filter id="mono" color-interpolation-filters="sRGB"><feColorMatrix type="matrix"
    values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1 1 1 0 -0.6"/></filter>`;
  return yield* rasterize(
    "terminal",
    canvasSvg(
      size,
      monochrome ? `<defs>${mask}</defs><g filter="url(#mono)">${terminal}</g>` : terminal,
    ),
    size,
  );
});

const renderSplashIcon = Effect.fn("androidIcons.renderSplashIcon")(function* (
  repositoryRoot: string,
  variant: IconVariant,
) {
  const background = yield* solidCanvas(variant, SPLASH_CANVAS, BACKGROUNDS[variant]);
  const foreground = yield* renderTerminal(repositoryRoot, SPLASH_CANVAS);
  return yield* composite(`${variant}-splash`, background, [{ input: foreground }]);
});

const exportAndroidIcons = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repositoryRoot = path.resolve(import.meta.dirname, "..");
  const notificationIcon = yield* renderTerminal(repositoryRoot, 96, true);
  yield* fs.writeFile(
    path.join(
      repositoryRoot,
      "apps/mobile/modules/bottega-agent-notifications/android/src/main/res/drawable/agent_activity_mark.png",
    ),
    notificationIcon,
  );
  const outputs = [
    ["android-icon-mark.png", yield* renderTerminal(repositoryRoot, ADAPTIVE_CANVAS, true)],
    ["android-notification-icon.png", notificationIcon],
    ["android-icon-foreground.png", yield* renderTerminal(repositoryRoot, ADAPTIVE_CANVAS)],
    [
      "android-icon-background-dev.png",
      yield* solidCanvas("dev", ADAPTIVE_CANVAS, BACKGROUNDS.dev),
    ],
    [
      "android-icon-background-nightly.png",
      yield* solidCanvas("nightly", ADAPTIVE_CANVAS, BACKGROUNDS.nightly),
    ],
    ["android-splash-icon-dev.png", yield* renderSplashIcon(repositoryRoot, "dev")],
    ["android-splash-icon-nightly.png", yield* renderSplashIcon(repositoryRoot, "nightly")],
    ["android-splash-icon-prod.png", yield* renderSplashIcon(repositoryRoot, "prod")],
  ] as const;
  for (const [name, contents] of outputs) {
    yield* fs.writeFile(path.join(repositoryRoot, OUTPUT_DIRECTORY, name), contents);
    yield* Console.log(`wrote ${OUTPUT_DIRECTORY}/${name}`);
  }
});

if (import.meta.main) {
  exportAndroidIcons.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
}
