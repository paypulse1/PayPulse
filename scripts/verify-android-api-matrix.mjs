#!/usr/bin/env node
/**
 * Asserts that the emulator smoke-test matrix stays within the app's declared
 * Android support range.
 *
 * The supported range is minSdkVersion..targetSdkVersion from
 * android/variables.gradle. The emulator matrix in
 * .github/workflows/android-build-check.yml must:
 * - only contain API levels inside that range, without duplicates;
 * - include both bounds (the oldest supported and the targeted version);
 * - match the report job's EXPECTED_API_LEVELS list exactly.
 *
 * Usage: node scripts/verify-android-api-matrix.mjs [repo-root]
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const GRADLE_VARIABLES = "android/variables.gradle"
export const WORKFLOW = ".github/workflows/android-build-check.yml"

/** Reads minSdkVersion and targetSdkVersion from a Gradle ext block. */
export function readSdkRange(gradleText) {
  const read = (name) => {
    const match = gradleText.match(new RegExp(`^\\s*${name}\\s*=\\s*(\\d+)\\s*$`, "m"))
    return match ? Number(match[1]) : null
  }
  return { min: read("minSdkVersion"), target: read("targetSdkVersion") }
}

/** Reads the emulator matrix API levels and the report's expected list. */
export function readWorkflowLevels(workflowText) {
  const job = workflowText.match(/^ {2}emulator-smoke-test:\n([\s\S]*?)(?=^ {2}[A-Za-z0-9_-]+:\n|(?![\s\S]))/m)
  const matrix = job
    ? [...job[1].matchAll(/^\s*-\s*api-level:\s*(\d+)\b/gm)].map((match) => Number(match[1]))
    : []
  const expectedMatch = workflowText.match(/EXPECTED_API_LEVELS:\s*["']?([\d,\s]+)["']?/)
  const expected = expectedMatch
    ? expectedMatch[1].split(",").map((level) => level.trim()).filter(Boolean).map(Number)
    : null
  return { matrix, expected }
}

/** Returns a list of problems; an empty list means the matrix is valid. */
export function checkMatrix({ min, target }, { matrix, expected }) {
  const errors = []
  if (min === null) errors.push(`${GRADLE_VARIABLES}: minSdkVersion is not declared`)
  if (target === null) errors.push(`${GRADLE_VARIABLES}: targetSdkVersion is not declared`)
  if (errors.length) return errors
  if (min > target) {
    errors.push(`${GRADLE_VARIABLES}: minSdkVersion ${min} is above targetSdkVersion ${target}`)
    return errors
  }
  if (!matrix.length) {
    errors.push(`${WORKFLOW}: emulator-smoke-test matrix has no api-level entries`)
    return errors
  }

  const outside = matrix.filter((level) => level < min || level > target)
  if (outside.length) {
    errors.push(
      `${WORKFLOW}: emulator matrix API ${outside.join(", ")} is outside the supported range ${min}-${target}`,
    )
  }
  const duplicates = matrix.filter((level, index) => matrix.indexOf(level) !== index)
  if (duplicates.length) {
    errors.push(`${WORKFLOW}: emulator matrix lists API ${[...new Set(duplicates)].join(", ")} more than once`)
  }
  for (const [bound, label] of [
    [min, "minSdkVersion"],
    [target, "targetSdkVersion"],
  ]) {
    if (!matrix.includes(bound)) {
      errors.push(`${WORKFLOW}: emulator matrix must include API ${bound} (${label})`)
    }
  }

  if (expected === null) {
    errors.push(`${WORKFLOW}: smoke-test-report EXPECTED_API_LEVELS is not set`)
  } else {
    const sortedMatrix = [...new Set(matrix)].sort((a, b) => a - b).join(",")
    const sortedExpected = [...new Set(expected)].sort((a, b) => a - b).join(",")
    if (sortedMatrix !== sortedExpected) {
      errors.push(
        `${WORKFLOW}: EXPECTED_API_LEVELS (${expected.join(",")}) does not match the emulator matrix (${matrix.join(",")})`,
      )
    }
  }
  return errors
}

/** Verifies the repository at rootDir. */
export function verifyAndroidApiMatrix(rootDir) {
  const range = readSdkRange(readFileSync(path.join(rootDir, GRADLE_VARIABLES), "utf8"))
  const levels = readWorkflowLevels(readFileSync(path.join(rootDir, WORKFLOW), "utf8"))
  return { range, levels, errors: checkMatrix(range, levels) }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const root = path.resolve(process.argv[2] ?? ".")
  const { range, levels, errors } = verifyAndroidApiMatrix(root)
  if (errors.length) {
    for (const error of errors) console.error(`::error::${error}`)
    console.error(`Android emulator matrix check failed with ${errors.length} problem(s).`)
    process.exit(1)
  }
  console.log(
    `Android emulator matrix OK: API ${levels.matrix.join(", ")} within supported range ${range.min}-${range.target}.`,
  )
}
