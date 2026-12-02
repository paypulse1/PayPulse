import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { buildReport } from "./android-smoke-report.mjs"

const dirs = []
function results(entries) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "smoke-report-"))
  dirs.push(dir)
  for (const [name, content] of Object.entries(entries)) {
    mkdirSync(path.join(dir, name), { recursive: true })
    writeFileSync(path.join(dir, name, "result.json"), typeof content === "string" ? content : JSON.stringify(content))
  }
  return dir
}
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

describe("Android smoke test report", () => {
  it("lists each expected API level with its result", () => {
    const dir = results({
      "smoke-api24": { status: "passed", apiLevel: "24", androidVersion: "7.0", webViewVersion: "52.0", launchTimeMs: "1500" },
      "smoke-api34": { status: "failed", apiLevel: "34", androidVersion: "14", reason: "com.paypulse.merchant crashed after launch" },
    })
    const report = buildReport(dir, ["24", "34", "36"])
    expect(report).toMatchObject({ passed: 1, failed: 1, missing: 1 })
    expect(report.markdown).toContain("1/3 Android versions passed, 1 failed, 1 without a result.")
    expect(report.markdown).toContain("| 24 | ✅ Passed | 7.0 | 52.0 | 1500 ms | — |")
    expect(report.markdown).toContain("| 34 | ❌ Failed | 14 |")
    expect(report.markdown).toContain("crashed after launch")
    expect(report.markdown).toContain("| 36 | ⚠️ No result |")
  })

  it("reports unreadable result files as failures", () => {
    const report = buildReport(results({ "smoke-api28": "{not json" }), ["28"])
    expect(report.failed).toBe(1)
    expect(report.missing).toBe(1)
  })
})
