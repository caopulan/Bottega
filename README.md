# Bottega

Bottega runs coding agents on your own machine. Use the desktop or web app to start a thread, review changes and run commands, then reconnect to the same server from your phone.

## Run from source

Install the Node and pnpm versions in [package.json](./package.json), then run the following commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by the development server. To run the Electron app, use `pnpm dev:desktop`. See the [development guide](./docs/operations/00_development.md) for device builds and environment setup.

## Documentation

- [Project releases](https://github.com/caopulan/bottega/releases)
- [User guides](./docs/README.md)
- [Remote access](./docs/user/remote-access.md)
- [Provider setup](./docs/user/install.md#providers)
- [Contributing](./CONTRIBUTING.md)

## Acknowledgements

Bottega is an independent RenaissanceMind project incorporating MIT-licensed open-source code originally created for T3 Code. It is not affiliated with or endorsed by T3 Tools, Inc.

The source code is covered by the [MIT license](./LICENSE). Third-party trademark notices are documented in [TRADEMARK.md](./TRADEMARK.md).
