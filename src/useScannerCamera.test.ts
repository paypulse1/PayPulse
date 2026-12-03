import { describe, expect, it } from "vitest"

import { scannerCameraError } from "./useScannerCamera"

describe("scanner camera errors", () => {
  it("preserves the permission, missing camera and camera-in-use messages", () => {
    expect(
      scannerCameraError(new DOMException("", "NotAllowedError")),
    ).toContain(
      "Camera access was denied",
    )

    expect(
      scannerCameraError(new DOMException("", "PermissionDeniedError")),
    ).toContain(
      "Camera access was denied",
    )

    expect(scannerCameraError(new DOMException("", "NotFoundError"))).toContain(
      "No camera was found",
    )

    expect(
      scannerCameraError(new DOMException("", "NotReadableError")),
    ).toContain(
      "already in use",
    )

    expect(scannerCameraError(new Error("camera failed"))).toBe("camera failed")

    expect(scannerCameraError(null)).toContain("Camera access is unavailable")
  })
})
