import { describe, expect, it } from "vite-plus/test";

import { mobileApplicationActiveWakeup } from "./app-state-wakeups";

describe("mobileApplicationActiveWakeup", () => {
  it("uses the 25-second grace fallback when native expiration is not provided", () => {
    expect(mobileApplicationActiveWakeup(1_000, 11_000)).toBe("application-active-probe");
    expect(mobileApplicationActiveWakeup(1_000, 25_999)).toBe("application-active-probe");
    expect(mobileApplicationActiveWakeup(1_000, 26_000)).toBe("application-active-long");
    expect(mobileApplicationActiveWakeup(null, 50_000)).toBe("application-active-probe");
  });

  it("treats an expired native background grace task as a long resume immediately", () => {
    expect(mobileApplicationActiveWakeup(1_000, 6_000, { graceExpired: true })).toBe(
      "application-active-long",
    );
    expect(mobileApplicationActiveWakeup(null, 6_000, { graceExpired: true })).toBe(
      "application-active-long",
    );
  });

  it("keeps an unexpired native grace window as a probe up to the safety ceiling", () => {
    expect(mobileApplicationActiveWakeup(1_000, 29_000, { graceExpired: false })).toBe(
      "application-active-probe",
    );
    expect(mobileApplicationActiveWakeup(1_000, 60_999, { graceExpired: false })).toBe(
      "application-active-probe",
    );
    expect(mobileApplicationActiveWakeup(1_000, 61_000, { graceExpired: false })).toBe(
      "application-active-long",
    );
  });
});
