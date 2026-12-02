import { cpSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import { readPng, verifyAndroidIcons } from "./verify-android-icons.mjs"

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../android/app")
const tempDirs = []

function copyAppResources() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "android-icons-"))
  tempDirs.push(dir)
  cpSync(path.join(appDir, "src/main/res"), path.join(dir, "src/main/res"), { recursive: true })
  cpSync(path.join(appDir, "src/main/AndroidManifest.xml"), path.join(dir, "src/main/AndroidManifest.xml"))
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("Android launcher icon verification", () => {
  it("accepts the committed adaptive and legacy launcher icons", () => {
    const { errors, checkedFiles } = verifyAndroidIcons(appDir)
    expect(errors).toEqual([])
    expect(checkedFiles).toBeGreaterThanOrEqual(17)
  })

  it("fully decodes the committed launcher PNGs", () => {
    const png = readPng(path.join(appDir, "src/main/res/mipmap-xxxhdpi/ic_launcher_round.png"))
    expect(png.width).toBe(192)
    expect(png.pixels).not.toBeNull()
  })

  it("reports missing, corrupt, mis-sized and unresolved icon resources", () => {
    const dir = copyAppResources()
    const res = path.join(dir, "src/main/res")

    unlinkSync(path.join(res, "mipmap-hdpi/ic_launcher_round.png"))

    const corrupt = readFileSync(path.join(res, "mipmap-mdpi/ic_launcher.png"))
    corrupt[corrupt.length - 20] ^= 0xff
    writeFileSync(path.join(res, "mipmap-mdpi/ic_launcher.png"), corrupt)

    cpSync(
      path.join(res, "drawable-mdpi/ic_launcher_foreground.png"),
      path.join(res, "drawable-xxhdpi/ic_launcher_foreground.png"),
    )

    const colors = path.join(res, "values/ic_launcher_background.xml")
    writeFileSync(colors, readFileSync(colors, "utf8").replace(/\s*<color name="ic_launcher_adaptive_background">[^<]*<\/color>/, ""))

    const roundXml = path.join(res, "mipmap-anydpi-v26/ic_launcher_round.xml")
    writeFileSync(roundXml, readFileSync(roundXml, "utf8").replace(/\s*<foreground[^>]*\/>/, ""))

    const { errors } = verifyAndroidIcons(dir)
    const report = errors.join("\n")
    expect(report).toContain("mipmap-hdpi/ic_launcher_round.png: missing legacy round launcher icon")
    expect(report).toMatch(/mipmap-mdpi\/ic_launcher\.png: invalid PNG/)
    expect(report).toContain("drawable-xxhdpi/ic_launcher_foreground.png: adaptive foreground layer must be 324x324px, got 108x108")
    expect(report).toContain("references @color/ic_launcher_adaptive_background, which is not defined")
    expect(report).toContain("mipmap-anydpi-v26/ic_launcher_round.xml: missing <foreground> layer")
  })

  it("requires the manifest to declare icon and roundIcon", () => {
    const dir = copyAppResources()
    const manifest = path.join(dir, "src/main/AndroidManifest.xml")
    writeFileSync(manifest, readFileSync(manifest, "utf8").replace(/\s*android:roundIcon="[^"]*"/, ""))
    const { errors } = verifyAndroidIcons(dir)
    expect(errors).toContain("AndroidManifest.xml: <application> must set android:roundIcon to a @mipmap resource")
  })
})
