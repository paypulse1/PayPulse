import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Resvg } from "@resvg/resvg-js"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }

export function brandIconPng(mark, size, variant) {
  const image = `data:image/png;base64,${mark.toString("base64")}`
  const background = variant === "foreground" ? "" : variant === "round"
    ? '<circle cx="54" cy="54" r="54" fill="#ffffff"/>'
    : '<rect width="108" height="108" fill="#ffffff"/>'
  const inset = variant === "foreground" ? 18 : 13
  const extent = 108 - inset * 2
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 108 108">${background}<image href="${image}" x="${inset}" y="${inset}" width="${extent}" height="${extent}"/></svg>`
  return new Resvg(svg).render().asPng()
}

export function brandIconOutputs() {
  const mark = readFileSync(path.join(root, "public", "paypulse-mark.png"))
  const res = path.join(root, "android", "app", "src", "main", "res")
  const outputs = []
  for (const [density, scale] of Object.entries(densities)) {
    outputs.push(
      [path.join(res, `mipmap-${density}`, "ic_launcher.png"), brandIconPng(mark, 48 * scale, "square")],
      [path.join(res, `mipmap-${density}`, "ic_launcher_round.png"), brandIconPng(mark, 48 * scale, "round")],
      [path.join(res, `drawable-${density}`, "ic_launcher_foreground.png"), brandIconPng(mark, 108 * scale, "foreground")],
    )
  }
  outputs.push([
    path.join(root, "android", "play-listing", "en-US", "assets", "icon.png"),
    brandIconPng(mark, 512, "square"),
  ])
  return outputs
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [file, contents] of brandIconOutputs()) writeFileSync(file, contents)
  console.log("Generated PayPulse Android and Play icons.")
}
