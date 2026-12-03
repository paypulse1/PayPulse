import { describe, expect, it } from "vitest"
import { findAndroidApk } from "./androidReleaseAssets"

describe("Android release APK selection", () => {
  it.each([
    [true, "paypulse-live.apk", "drpay-live.apk"],
    [false, "paypulse.apk", "drpay.apk"],
  ])("prefers PayPulse and supports older releases (live: %s)", (live, current, legacy) => {
    expect(findAndroidApk([{ name: legacy }, { name: current }], live)?.name).toBe(current)
    expect(findAndroidApk([{ name: legacy }], live)?.name).toBe(legacy)
    expect(findAndroidApk([{ name: "unrelated.apk" }], live)).toBeUndefined()
  })
})
