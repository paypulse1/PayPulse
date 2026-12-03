import { afterEach, describe, expect, it, vi } from "vitest"

import {
  decodeScannerImage,
  scannerImageError,
  validateScannerImage,
} from "./scannerImage"

const { decodeImage, decodeCanvas } = vi.hoisted(() => ({
  decodeImage: vi.fn(),

  decodeCanvas: vi.fn(),
}))

vi.mock("@zxing/browser", () => ({
  BrowserQRCodeReader: class {
    decodeFromImageElement = decodeImage

    decodeFromCanvas = decodeCanvas
  },
}))

afterEach(() => {
  vi.restoreAllMocks()

  vi.unstubAllGlobals()

  decodeImage.mockReset()

  decodeCanvas.mockReset()
})

describe("scanner image handling", () => {
  it("validates the file type and 10 MB limit", () => {
    expect(
      validateScannerImage(new File(["x"], "qr.txt", { type: "text/plain" })),
    )

      .toBe("Choose a valid image file containing a QR code.")

    expect(
      validateScannerImage(
        new File([new Uint8Array(10 * 1024 * 1024 + 1)], "qr.png", {
          type: "image/png",
        }),
      ),
    ).toBe("This image is larger than 10 MB. Choose a smaller QR image.")

    expect(
      validateScannerImage(new File(["x"], "qr.png", { type: "image/png" })),
    )

      .toBe("")
  })

  it("reads a decoded image and releases its object URL", async () => {
    const revoke = vi.fn()

    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:qr"),
      revokeObjectURL: revoke,
    })

    vi.stubGlobal(
      "Image",
      class {
        src = ""

        naturalWidth = 100

        naturalHeight = 100

        decode = vi.fn().mockResolvedValue(undefined)
      },
    )

    decodeImage.mockResolvedValue({ getText: () => "payload" })

    await expect(decodeScannerImage(new File(["x"], "qr.png"))).resolves.toBe(
      "payload",
    )

    expect(revoke).toHaveBeenCalledWith("blob:qr")
  })

  it("uses a scaled canvas if direct decoding fails", async () => {
    const drawImage = vi.fn()

    const context = { imageSmoothingEnabled: true, drawImage }

    const canvas = { width: 0, height: 0, getContext: vi.fn(() => context) }

    vi.stubGlobal("URL", {
      createObjectURL: () => "blob:qr",
      revokeObjectURL: vi.fn(),
    })

    vi.stubGlobal(
      "Image",
      class {
        src = ""

        naturalWidth = 400

        naturalHeight = 200

        decode = vi.fn().mockResolvedValue(undefined)
      },
    )

    vi.stubGlobal("document", { createElement: vi.fn(() => canvas) })

    decodeImage.mockRejectedValue(new Error("not found"))

    decodeCanvas.mockReturnValue({ getText: () => "fallback" })

    await expect(decodeScannerImage(new File(["x"], "qr.png"))).resolves.toBe(
      "fallback",
    )

    expect(canvas).toMatchObject({ width: 1200, height: 600 })

    expect(context.imageSmoothingEnabled).toBe(false)

    expect(drawImage).toHaveBeenCalledOnce()
  })

  it("rejects oversized dimensions and releases the object URL", async () => {
    const revoke = vi.fn()

    vi.stubGlobal("URL", {
      createObjectURL: () => "blob:qr",
      revokeObjectURL: revoke,
    })

    vi.stubGlobal(
      "Image",
      class {
        src = ""

        naturalWidth = 6000

        naturalHeight = 5000

        decode = vi.fn().mockResolvedValue(undefined)
      },
    )

    await expect(decodeScannerImage(new File(["x"], "qr.png"))).rejects.toThrow(
      "24 megapixels",
    )

    expect(revoke).toHaveBeenCalledWith("blob:qr")
  })

  it("preserves messages for unreadable images and other failures", () => {
    const notFound = new Error("not found")

    notFound.name = "NotFoundException"

    expect(scannerImageError(notFound)).toBe(
      "No QR code was found in that image.",
    )

    expect(scannerImageError(new Error("broken"))).toBe(
      "Could not read the uploaded QR: broken",
    )

    expect(scannerImageError(null)).toBe("Could not read the uploaded QR.")
  })
})
