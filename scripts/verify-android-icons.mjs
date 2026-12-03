#!/usr/bin/env node
/**
 * Verifies Android launcher icon resources without third-party dependencies.
 *
 * Checks that the manifest's icon and roundIcon resources exist as:
 * - adaptive icons in mipmap-anydpi-v26 with resolvable background/foreground
 *   (and optional monochrome) layers, density-complete and correctly sized;
 * - legacy PNG icons in every density bucket with the expected square size.
 * Every PNG is fully parsed: signature, chunk CRCs, zlib data, row filters.
 *
 * Usage: node scripts/verify-android-icons.mjs [android/app]
 */
import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { inflateSync } from "node:zlib"

export const DENSITIES = ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"]
const DENSITY_SCALE = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
const LEGACY_ICON_DP = 48
const ADAPTIVE_LAYER_DP = 108
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
const RESOURCE_EXTENSIONS = [".png", ".9.png", ".webp", ".xml", ".jpg"]

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function unfilter(raw, stride, height, bytesPerPixel) {
  const out = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const row = y * stride
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bytesPerPixel ? out[row + x - bytesPerPixel] : 0
      const b = y > 0 ? out[row - stride + x] : 0
      const c = x >= bytesPerPixel && y > 0 ? out[row - stride + x - bytesPerPixel] : 0
      const value = raw[src + x]
      let predicted
      switch (filter) {
        case 0:
          predicted = 0
          break
        case 1:
          predicted = a
          break
        case 2:
          predicted = b
          break
        case 3:
          predicted = (a + b) >> 1
          break
        case 4: {
          const pa = Math.abs(b - c)
          const pb = Math.abs(a - c)
          const pc = Math.abs(a + b - 2 * c)
          predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
          break
        }
        default:
          throw new Error(`invalid filter type ${filter} on row ${y}`)
      }
      out[row + x] = (value + predicted) & 0xff
    }
  }
  return out
}

/** Parses and fully decodes a PNG file, throwing a descriptive error if invalid. */
export function readPng(file) {
  const data = readFileSync(file)
  if (data.length < 8 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("not a PNG file (bad signature)")
  }
  let offset = 8
  let header = null
  let ended = false
  const idat = []
  while (offset < data.length) {
    if (offset + 12 > data.length) throw new Error("truncated chunk header")
    const length = data.readUInt32BE(offset)
    const type = data.toString("latin1", offset + 4, offset + 8)
    const bodyEnd = offset + 8 + length
    if (bodyEnd + 4 > data.length) throw new Error(`truncated ${type} chunk`)
    if (crc32(data.subarray(offset + 4, bodyEnd)) !== data.readUInt32BE(bodyEnd)) {
      throw new Error(`CRC mismatch in ${type} chunk`)
    }
    const body = data.subarray(offset + 8, bodyEnd)
    if (type === "IHDR") {
      header = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        bitDepth: body[8],
        colorType: body[9],
        interlace: body[12],
      }
    } else if (type === "IDAT") {
      idat.push(body)
    } else if (type === "IEND") {
      ended = true
      break
    }
    offset = bodyEnd + 4
  }
  if (!header) throw new Error("missing IHDR chunk")
  if (!idat.length) throw new Error("missing IDAT image data")
  if (!ended) throw new Error("missing IEND chunk")
  if (!header.width || !header.height) throw new Error("zero image dimensions")
  const channels = CHANNELS[header.colorType]
  if (!channels) throw new Error(`unsupported color type ${header.colorType}`)

  let raw
  try {
    raw = inflateSync(Buffer.concat(idat))
  } catch {
    throw new Error("image data is not valid zlib data")
  }
  const png = { ...header, channels, pixels: null }
  if (header.interlace === 0) {
    const bitsPerPixel = channels * header.bitDepth
    const stride = Math.ceil((header.width * bitsPerPixel) / 8)
    if (raw.length !== header.height * (stride + 1)) {
      throw new Error("image data length does not match its dimensions")
    }
    png.pixels = unfilter(raw, stride, header.height, Math.max(1, bitsPerPixel >> 3))
  }
  return png
}

function alphaAt(png, x, y) {
  if (png.colorType !== 6 || png.bitDepth !== 8 || !png.pixels) return null
  return png.pixels[(y * png.width + x) * 4 + 3]
}

function listDirs(resDir, type) {
  if (!existsSync(resDir)) return []
  return readdirSync(resDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => name === type || name.startsWith(`${type}-`))
}

function densityOf(dirName) {
  return DENSITIES.find((density) => dirName.split("-").includes(density)) ?? null
}

/** Finds every file that defines a resource reference such as @drawable/name. */
function resolveReference(resDir, reference) {
  const match = reference.match(/^@(color|drawable|mipmap)\/([A-Za-z0-9_.]+)$/)
  if (!match) return { error: `unsupported resource reference "${reference}"` }
  const [, type, name] = match
  if (type === "color") {
    const pattern = new RegExp(`<color\\s+name="${name.replace(/\./g, "\\.")}"\\s*>`)
    const files = listDirs(resDir, "values").flatMap((dir) =>
      readdirSync(path.join(resDir, dir))
        .filter((file) => file.endsWith(".xml"))
        .map((file) => path.join(resDir, dir, file))
        .filter((file) => pattern.test(readFileSync(file, "utf8"))),
    )
    return { type, name, files }
  }
  const files = listDirs(resDir, type).flatMap((dir) =>
    RESOURCE_EXTENSIONS.map((ext) => path.join(resDir, dir, `${name}${ext}`)).filter(existsSync),
  )
  return { type, name, files }
}

/** Verifies launcher icons for an Android app module directory (e.g. android/app). */
export function verifyAndroidIcons(androidAppDir) {
  const errors = []
  let checkedFiles = 0
  const mainDir = path.join(androidAppDir, "src", "main")
  const resDir = path.join(mainDir, "res")
  const manifestPath = path.join(mainDir, "AndroidManifest.xml")
  const rel = (file) => path.relative(androidAppDir, file).split(path.sep).join("/")

  const checkPng = (file, expectedSize, label) => {
    checkedFiles += 1
    let png
    try {
      png = readPng(file)
    } catch (error) {
      errors.push(`${rel(file)}: invalid PNG (${error.message})`)
      return null
    }
    if (png.width !== png.height) {
      errors.push(`${rel(file)}: ${label} must be square, got ${png.width}x${png.height}`)
    } else if (expectedSize && png.width !== expectedSize) {
      errors.push(
        `${rel(file)}: ${label} must be ${expectedSize}x${expectedSize}px, got ${png.width}x${png.height}`,
      )
    }
    return png
  }

  if (!existsSync(manifestPath)) {
    return { errors: [`${rel(manifestPath)} is missing`], checkedFiles }
  }
  const manifest = readFileSync(manifestPath, "utf8")
  const icons = []
  for (const [attribute, round] of [
    ["icon", false],
    ["roundIcon", true],
  ]) {
    const name = manifest.match(new RegExp(`android:${attribute}="@mipmap/([A-Za-z0-9_.]+)"`))?.[1]
    if (name) icons.push({ name, round })
    else errors.push(`AndroidManifest.xml: <application> must set android:${attribute} to a @mipmap resource`)
  }

  for (const { name, round } of icons) {
    const legacyLabel = round ? "legacy round launcher icon" : "legacy launcher icon"
    for (const density of DENSITIES) {
      const file = path.join(resDir, `mipmap-${density}`, `${name}.png`)
      if (!existsSync(file)) {
        errors.push(`${rel(file)}: missing ${legacyLabel}`)
        continue
      }
      const png = checkPng(file, Math.round(LEGACY_ICON_DP * DENSITY_SCALE[density]), legacyLabel)
      if (png && round) {
        const last = png.width - 1
        const corners = [alphaAt(png, 0, 0), alphaAt(png, last, 0), alphaAt(png, 0, last), alphaAt(png, last, last)]
        if (corners.every((alpha) => alpha !== null) && corners.some((alpha) => alpha > 16)) {
          errors.push(`${rel(file)}: round launcher icon must have transparent corners`)
        }
      }
    }

    const adaptiveFile = path.join(resDir, "mipmap-anydpi-v26", `${name}.xml`)
    if (!existsSync(adaptiveFile)) {
      errors.push(`${rel(adaptiveFile)}: missing adaptive launcher icon`)
      continue
    }
    checkedFiles += 1
    const xml = readFileSync(adaptiveFile, "utf8")
    if (!/<adaptive-icon\b[^>]*xmlns:android="http:\/\/schemas\.android\.com\/apk\/res\/android"/.test(xml)) {
      errors.push(`${rel(adaptiveFile)}: root element must be <adaptive-icon> with the android namespace`)
      continue
    }
    for (const layer of ["background", "foreground", "monochrome"]) {
      const element = xml.match(new RegExp(`<${layer}\\b([^>]*)/?>`))
      if (!element) {
        if (layer !== "monochrome") errors.push(`${rel(adaptiveFile)}: missing <${layer}> layer`)
        continue
      }
      const reference = element[1].match(/android:drawable="([^"]+)"/)?.[1]
      if (!reference) {
        errors.push(`${rel(adaptiveFile)}: <${layer}> must set android:drawable`)
        continue
      }
      const resolved = resolveReference(resDir, reference)
      if (resolved.error) {
        errors.push(`${rel(adaptiveFile)}: <${layer}> ${resolved.error}`)
        continue
      }
      if (!resolved.files.length) {
        errors.push(`${rel(adaptiveFile)}: <${layer}> references ${reference}, which is not defined`)
        continue
      }
      if (resolved.type === "color") continue

      const pngs = resolved.files.filter((file) => file.endsWith(".png") && !file.endsWith(".9.png"))
      const densityIndependent = resolved.files.some((file) => {
        const dir = path.basename(path.dirname(file))
        return !densityOf(dir) || !file.endsWith(".png")
      })
      if (!densityIndependent) {
        const covered = new Set(pngs.map((file) => densityOf(path.basename(path.dirname(file)))))
        const missing = DENSITIES.filter((density) => !covered.has(density))
        if (missing.length) {
          errors.push(`${reference} (${layer} layer) is missing density buckets: ${missing.join(", ")}`)
        }
      }
      for (const file of pngs) {
        const density = densityOf(path.basename(path.dirname(file)))
        const expected = density ? Math.round(ADAPTIVE_LAYER_DP * DENSITY_SCALE[density]) : null
        checkPng(file, expected, `adaptive ${layer} layer`)
      }
      for (const file of resolved.files.filter((item) => item.endsWith(".xml"))) {
        checkedFiles += 1
        if (!/^\s*(<\?xml[^>]*\?>\s*)?</.test(readFileSync(file, "utf8"))) {
          errors.push(`${rel(file)}: ${layer} drawable is not an XML document`)
        }
      }
    }
  }
  return { errors, checkedFiles }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const appDir = path.resolve(process.argv[2] ?? "android/app")
  const { errors, checkedFiles } = verifyAndroidIcons(appDir)
  if (errors.length) {
    for (const error of errors) console.error(`::error::${error}`)
    console.error(`Android launcher icon check failed with ${errors.length} problem(s).`)
    process.exit(1)
  }
  console.log(`Android launcher icons OK (${checkedFiles} resource files verified).`)
}
