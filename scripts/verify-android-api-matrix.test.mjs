import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { checkMatrix, readSdkRange, readWorkflowLevels, verifyAndroidApiMatrix } from "./verify-android-api-matrix.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const range = { min: 24, target: 36 }

const workflow = (levels, expected = levels.join(",")) => `jobs:
  emulator-smoke-test:
    strategy:
      matrix:
        include:
${levels.map((level) => `          - api-level: ${level} # comment\n            target: google_apis`).join("\n")}
  smoke-test-report:
    env:
      EXPECTED_API_LEVELS: "${expected}"
`

describe("Android emulator API matrix", () => {
  it("accepts the committed workflow and Gradle range", () => {
    const { errors, range: declared, levels } = verifyAndroidApiMatrix(root)
    expect(errors).toEqual([])
    expect(levels.matrix).toContain(declared.min)
    expect(levels.matrix).toContain(declared.target)
  })

  it("reads the declared SDK range from Gradle", () => {
    expect(readSdkRange("ext {\n    minSdkVersion = 24\n    compileSdkVersion = 36\n    targetSdkVersion = 36\n}")).toEqual(range)
  })

  it("reads matrix levels only from the emulator job", () => {
    const text = `${workflow([24, 36])}  other-job:\n    strategy:\n      matrix:\n        include:\n          - api-level: 99\n`
    expect(readWorkflowLevels(text).matrix).toEqual([24, 36])
  })

  it("rejects levels outside the supported range", () => {
    const errors = checkMatrix(range, readWorkflowLevels(workflow([21, 24, 36, 37])))
    expect(errors.join("\n")).toContain("API 21, 37 is outside the supported range 24-36")
  })

  it("requires both bounds and no duplicates", () => {
    const errors = checkMatrix(range, readWorkflowLevels(workflow([28, 34, 34]))).join("\n")
    expect(errors).toContain("must include API 24 (minSdkVersion)")
    expect(errors).toContain("must include API 36 (targetSdkVersion)")
    expect(errors).toContain("lists API 34 more than once")
  })

  it("requires the report's expected levels to match the matrix", () => {
    const errors = checkMatrix(range, readWorkflowLevels(workflow([24, 30, 36], "24,36")))
    expect(errors.join("\n")).toContain("does not match the emulator matrix")
  })

  it("reports a missing SDK declaration", () => {
    expect(checkMatrix({ min: null, target: 36 }, readWorkflowLevels(workflow([24, 36])))).toEqual([
      "android/variables.gradle: minSdkVersion is not declared",
    ])
  })
})
