#!/usr/bin/env node
/**
 * Builds a per-Android-version report from emulator smoke test results.
 *
 * Reads <results-dir>/<any>/result.json files written by android-smoke-test.sh,
 * compares them with the expected API levels and prints a Markdown table.
 * A version with no result.json (e.g. the emulator never booted) is reported
 * as "no result".
 *
 * Usage: node scripts/android-smoke-report.mjs <results-dir> <api,api,...>
 * Exit code: 0 when every expected version passed, 1 otherwise.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

function findResults(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) return findResults(full)
    return entry === "result.json" ? [full] : []
  })
}

function cell(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim() || "—"
}

/** Returns { markdown, passed, failed, missing } for the expected API levels. */
export function buildReport(resultsDir, expectedLevels) {
  const byLevel = new Map()
  for (const file of findResults(resultsDir)) {
    try {
      const result = JSON.parse(readFileSync(file, "utf8"))
      byLevel.set(String(result.apiLevel || result.deviceSdk), result)
    } catch {
      byLevel.set(`invalid:${file}`, { status: "invalid", reason: `unreadable ${path.basename(path.dirname(file))}/result.json` })
    }
  }

  const rows = []
  const counts = { passed: 0, failed: 0, missing: 0 }
  for (const level of expectedLevels) {
    const result = byLevel.get(String(level))
    if (!result) {
      counts.missing += 1
      rows.push(`| ${level} | ⚠️ No result | — | — | — | Emulator job produced no result (check the job log) |`)
      continue
    }
    const ok = result.status === "passed"
    counts[ok ? "passed" : "failed"] += 1
    const launch = result.launchTimeMs ? `${result.launchTimeMs} ms` : "—"
    rows.push(
      `| ${level} | ${ok ? "✅ Passed" : "❌ Failed"} | ${cell(result.androidVersion)} | ${cell(result.webViewVersion)} | ${launch} | ${ok ? "—" : cell(result.reason)} |`,
    )
  }
  for (const [key, result] of byLevel) {
    if (key.startsWith("invalid:")) {
      counts.failed += 1
      rows.push(`| ? | ❌ Invalid | — | — | — | ${cell(result.reason)} |`)
    }
  }

  const total = expectedLevels.length
  const markdown = [
    "### Android emulator smoke test",
    "",
    `${counts.passed}/${total} Android versions passed${counts.failed ? `, ${counts.failed} failed` : ""}${counts.missing ? `, ${counts.missing} without a result` : ""}.`,
    "",
    "| API level | Result | Android | WebView | Launch time | Failure reason |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n")
  return { markdown, ...counts }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const [dir = "smoke-results", levels = ""] = process.argv.slice(2)
  const expected = levels.split(",").map((level) => level.trim()).filter(Boolean)
  if (!expected.length) {
    console.error("Usage: android-smoke-report.mjs <results-dir> <api,api,...>")
    process.exit(2)
  }
  const report = buildReport(dir, expected)
  console.log(report.markdown)
  process.exit(report.failed || report.missing ? 1 : 0)
}
