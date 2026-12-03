function isQrDecodeMiss(error: unknown) {
  if (!(error instanceof Error)) return false

  return (
    ["NotFoundException", "ChecksumException", "FormatException"].includes(
      error.name,
    ) ||
    /no (?:multi.?format )?readers? (?:were )?able to detect/i.test(
      error.message,
    )
  )
}

export function scannerImageError(error: unknown) {
  return isQrDecodeMiss(error)
    ? "No QR code was found in that image."
    : error instanceof Error
      ? `Could not read the uploaded QR: ${error.message}`
      : "Could not read the uploaded QR."
}

export function validateScannerImage(file: File) {
  if (!file.type.startsWith("image/")) {
    return "Choose a valid image file containing a QR code."
  }

  if (file.size > 10 * 1024 * 1024) {
    return "This image is larger than 10 MB. Choose a smaller QR image."
  }

  return ""
}

export async function decodeScannerImage(file: File) {
  const imageUrl = URL.createObjectURL(file)

  try {
    const image = new Image()

    image.src = imageUrl

    await image.decode()

    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > 24_000_000
    ) {
      throw new Error(
        "This image is too large to scan safely. Choose an image under 24 megapixels.",
      )
    }

    const { BrowserQRCodeReader } = await import("@zxing/browser")

    const reader = new BrowserQRCodeReader()

    try {
      return (await reader.decodeFromImageElement(image)).getText()
    } catch {
      const canvas = document.createElement("canvas")

      const scale = Math.max(
        1,

        Math.min(3, 1600 / Math.max(image.naturalWidth, image.naturalHeight)),
      )

      canvas.width = Math.round(image.naturalWidth * scale)

      canvas.height = Math.round(image.naturalHeight * scale)

      const context = canvas.getContext("2d")

      if (!context) throw new Error("Could not prepare the uploaded image.")

      context.imageSmoothingEnabled = false

      context.drawImage(image, 0, 0, canvas.width, canvas.height)

      return reader.decodeFromCanvas(canvas).getText()
    }
  } finally {
    URL.revokeObjectURL(imageUrl)
  }
}
