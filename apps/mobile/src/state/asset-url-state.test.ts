import { describe, expect, it } from "@effect/vitest";

import { deriveAssetUrlState } from "./asset-url-state";

const SUCCESS = {
  _tag: "Success" as const,
  url: "https://environment.example/api/assets/abc",
  expiresAt: Number.MAX_SAFE_INTEGER,
};

describe("deriveAssetUrlState", () => {
  it("stops waiting once the environment is offline, retrying, or in error", () => {
    for (const connectionPhase of ["offline", "reconnecting", "error"] as const) {
      expect(deriveAssetUrlState({ connectionPhase, shared: { _tag: "Loading" } })).toEqual({
        _tag: "Failure",
        reason: "disconnected",
      });
    }
  });

  // regression: #9123 show an error instead of an endless preview spinner
  it("reports disconnected when the query failed while the environment is down", () => {
    for (const connectionPhase of ["available", "offline", "reconnecting", "error"] as const) {
      expect(deriveAssetUrlState({ connectionPhase, shared: { _tag: "Failure" } })).toEqual({
        _tag: "Failure",
        reason: "disconnected",
      });
    }
  });

  // regression: #54948 an image that already loaded stays visible while the connection drops
  it("keeps an already-resolved asset URL while the environment is reconnecting or offline", () => {
    const shared = SUCCESS;
    for (const connectionPhase of ["offline", "reconnecting"] as const) {
      expect(deriveAssetUrlState({ connectionPhase, shared })).toEqual(shared);
    }
  });

  it("reports disconnected to readers that fetch from the URL on demand", () => {
    const shared = { _tag: "Success", url: "https://host.example/clip.mp4", expiresAt: 1 } as const;
    for (const connectionPhase of ["offline", "reconnecting", "error"] as const) {
      expect(deriveAssetUrlState({ connectionPhase, shared, requiresConnection: true })).toEqual({
        _tag: "Failure",
        reason: "disconnected",
      });
    }
  });
});
