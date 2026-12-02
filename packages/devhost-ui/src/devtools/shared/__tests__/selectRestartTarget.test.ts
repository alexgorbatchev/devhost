import { describe, expect, test } from "bun:test";

import { formatRestartTargetLabel, selectRestartTarget } from "../selectRestartTarget";

describe("selectRestartTarget", () => {
  test("selects every changed service while leaving unchanged services running", () => {
    expect(
      selectRestartTarget(
        [
          { name: "api", managed: true, status: true, dirty: true },
          { name: "worker", managed: true, status: true },
          { name: "web", managed: true, status: true, dirty: true },
        ],
        "worker",
        "worker",
      ),
    ).toEqual({ reason: "changed", serviceNames: ["api", "web"] });
  });

  test("selects the service serving this page when nothing changed", () => {
    expect(
      selectRestartTarget(
        [
          { name: "api", managed: true, status: true },
          { name: "web", managed: true, status: true },
        ],
        "api",
        "web",
      ),
    ).toEqual({ reason: "page", serviceNames: ["api"] });
  });

  test("falls back to the primary service when no managed service serves this page", () => {
    const services = [
      { name: "docs", managed: false, status: true },
      { name: "web", managed: true, status: true },
    ];

    expect(selectRestartTarget(services, "docs", "web")).toEqual({ reason: "primary", serviceNames: ["web"] });
    expect(selectRestartTarget(services, null, "web")).toEqual({ reason: "primary", serviceNames: ["web"] });
  });

  test("does nothing without changed services, a page service, or a primary service", () => {
    expect(selectRestartTarget([], null, undefined)).toBeNull();
  });

  test("blocks the command while any service is restarting", () => {
    expect(
      selectRestartTarget(
        [
          { name: "api", managed: true, status: true, dirty: true },
          { name: "web", managed: true, status: true, restarting: true },
        ],
        "api",
        "api",
      ),
    ).toBeNull();
  });
});

describe("formatRestartTargetLabel", () => {
  test("names the one service it restarts and why", () => {
    expect(formatRestartTargetLabel({ reason: "page", serviceNames: ["api"] })).toBe("Restart api (this page)");
    expect(formatRestartTargetLabel({ reason: "primary", serviceNames: ["web"] })).toBe("Restart web (primary)");
  });

  test("keeps the changed-services label for changes and when nothing qualifies", () => {
    expect(formatRestartTargetLabel({ reason: "changed", serviceNames: ["api", "web"] })).toBe("Restart Changed");
    expect(formatRestartTargetLabel(null)).toBe("Restart Changed");
  });
});
