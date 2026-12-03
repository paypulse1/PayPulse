import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { brandIconOutputs } from "./generate-android-brand-icons.mjs"

describe("PayPulse Android branding", () => {
  it("uses the current PayPulse mark in all generated launcher and Play icons", () => {
    for (const [file, expected] of brandIconOutputs()) {
      expect(readFileSync(file).equals(expected), file).toBe(true)
    }
  }, 20000)
})
