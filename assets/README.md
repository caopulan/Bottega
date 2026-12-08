# Bottega artwork

`assets/prod/logo.svg` is the approved Bottega terminal illustration. The ivory case, orange eyes and black background are shared by all release channels. Dev and preview builds are identified by their application names and schemes.

| Surface                       | Source and outputs                                                                                                                                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple, Linux, Windows and web | `python3 assets/prod/sync-icon-layer.py` extracts the transparent terminal from the master. `vp run icons:export` renders the shared Icon Composer project into the paths in `scripts/lib/brand-assets.ts`. Verify the output with `vp run icons:check`. |
| Android                       | `vp run icons:export:android` renders the adaptive foreground, monochrome mask, notification icons, ongoing activity drawable and splash images.                                                                                                         |
| Widgets and in-app marks      | The WidgetKit asset and web component use the transparent terminal layer. React Native loads the platform rendition.                                                                                                                                     |
| Marketing and project browser | The icon export also updates favicons, social preview, channel cards and `assets/bottega-project.png`. Store screenshots should be captured from the signed build.                                                                                       |

The macOS PNG in `assets/prod/black-macos-1024.png` is the approved **macOS pre-Tahoe, Default, 1024pt, 1×** export. Icon Composer provides that preset in its GUI. The export script copies this master to development and nightly builds.
