import { describe, expect, it } from "vite-plus/test";
import { openClawConsoleTarget } from "./consoleTarget";

const directory = {
  bindingId: "mac",
  consoleUrl: "http://127.0.0.1:18789/",
  publicConsoleUrl: null,
};
const remote = {
  desktopGuest: false,
  connectionType: "BearerConnectionTarget" as const,
  environmentId: "mac",
  servingEnvironmentId: null,
  pageUrl: "https://client.example",
  environmentUrl: "https://my-mac.example",
};

describe("OpenClaw console routing", () => {
  it("keeps the original origin in the authenticated desktop guest", () => {
    expect(openClawConsoleTarget(directory, { ...remote, desktopGuest: true })).toEqual({
      kind: "desktop",
      url: directory.consoleUrl,
      bindingId: "mac",
    });
  });
  it("does not open the browser's own loopback for another environment", () => {
    expect(openClawConsoleTarget(directory, remote)).toBeNull();
    expect(
      openClawConsoleTarget(directory, {
        ...remote,
        environmentUrl: "http://localhost:3773/",
        pageUrl: "http://localhost:3773/",
      }),
    ).toBeNull();
    expect(
      openClawConsoleTarget(directory, { ...remote, connectionType: "PrimaryConnectionTarget" }),
    ).toBeNull();
  });
  it("opens the primary loopback host from its locally served web app", () => {
    expect(
      openClawConsoleTarget(directory, {
        ...remote,
        connectionType: "PrimaryConnectionTarget",
        pageUrl: "http://127.0.0.1:3773",
        environmentUrl: "http://localhost:3773",
      }),
    ).toEqual({ kind: "browser", url: directory.consoleUrl });
  });
  it("opens a directly paired Vite backend only when its identity matches the serving origin", () => {
    const paired = {
      ...remote,
      environmentUrl: "http://127.0.0.1:16377",
      pageUrl: "http://localhost:6277/bots",
      servingEnvironmentId: "mac",
    };
    expect(openClawConsoleTarget(directory, paired)).toEqual({
      kind: "browser",
      url: directory.consoleUrl,
    });
    expect(openClawConsoleTarget(directory, { ...paired, servingEnvironmentId: null })).toBeNull();
    expect(
      openClawConsoleTarget(directory, { ...paired, servingEnvironmentId: "another-mac" }),
    ).toBeNull();
    expect(
      openClawConsoleTarget(directory, { ...paired, connectionType: "SshConnectionTarget" }),
    ).toBeNull();
  });
  it("honors a reachable HTTPS control UI mount and excludes credential-bearing or non-web URLs", () => {
    const url = "https://mac.example/openclaw/";
    expect(openClawConsoleTarget({ ...directory, publicConsoleUrl: url }, remote)).toEqual({
      kind: "browser",
      url,
    });
    for (const rejected of [
      "https://user:secret@mac.example/",
      "https://mac.example/#token=test",
      "https://mac.example/?token=test",
      "javascript:void(0)",
    ]) {
      expect(
        openClawConsoleTarget({ ...directory, publicConsoleUrl: rejected }, remote),
      ).toBeNull();
    }
  });
});
