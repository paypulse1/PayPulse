import { useEffect, useRef, useState } from "react"
import {
  AlertCircle,
  Download,
  LoaderCircle,
  QrCode,
  X,
} from "lucide-react"
import type { MerchantQrDetails, TransferQrDetails } from "./lib/transferQr"
import { parseScannedQr } from "./lib/transferQr"
import QrPaymentDisplay from "./QrPaymentDisplay"
import { Button, IconButton } from "./AppPrimitives"
import AccessibleDialog from "./AccessibleDialog"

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

function isDetectedQrUnreadable(error: unknown) {
  return (
    error instanceof Error &&
    ["ChecksumException", "FormatException"].includes(error.name)
  )
}

export function ScannerSheet({
  onClose,
  onTransferQr,
}: {
  onClose: () => void
  onTransferQr: (details: TransferQrDetails) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const uploadRef = useRef<HTMLInputElement>(null)
  const [mode, setMode] = useState<"scan" | "merchant">("scan")
  const [cameraError, setCameraError] = useState("")
  const [cameraRetry, setCameraRetry] = useState(0)
  const [decodingUpload, setDecodingUpload] = useState(false)
  const [merchantQr, setMerchantQr] = useState<MerchantQrDetails | null>(null)
  const [merchantQrPayload, setMerchantQrPayload] = useState("")
  const [merchantQrAction, setMerchantQrAction] = useState("")

  function handlePayload(payload: string) {
    const scannedQr = parseScannedQr(payload)
    if (!scannedQr) {
      setCameraError(
        "This QR format is not recognized. Scan a QRPH P2P recipient code or QRPH P2M merchant code.",
      )
      return
    }
    if (scannedQr.type === "p2p") {
      onTransferQr(scannedQr.transfer)
      return
    }
    setMerchantQr(scannedQr.merchant)
    setMerchantQrPayload(payload)
    setMerchantQrAction("")
    setMode("merchant")
  }

  useEffect(() => {
    if (mode !== "scan" || decodingUpload || !videoRef.current) return
    let active = true
    let stopScanner: (() => void) | undefined
    void import("@zxing/browser")
      .then(({ BrowserQRCodeReader }) => {
        if (!active || !videoRef.current) return
        return new BrowserQRCodeReader().decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } } },
          videoRef.current,
          (result, error) => {
            if (!active) return
            if (result) {
              active = false
              stopScanner?.()
              setCameraError("")
              handlePayload(result.getText())
            } else if (isDetectedQrUnreadable(error)) {
              setCameraError(
                "The camera could not read the QR code. Improve the lighting, hold the phone steady, and try again.",
              )
            }
          },
        )
      })
      .then((controls) => {
        if (!controls) return
        if (active) stopScanner = () => controls.stop()
        else controls.stop()
      })
      .catch((error: unknown) => {
        if (!active) return
        if (
          error instanceof DOMException &&
          (error.name === "NotAllowedError" ||
            error.name === "PermissionDeniedError")
        ) {
          setCameraError(
            "Camera access was denied. Allow camera permission for PayPulse in your device settings, then try again.",
          )
        } else if (
          error instanceof DOMException &&
          error.name === "NotFoundError"
        ) {
          setCameraError(
            "No camera was found on this device. You can still upload a QR image.",
          )
        } else if (
          error instanceof DOMException &&
          error.name === "NotReadableError"
        ) {
          setCameraError(
            "The camera is already in use by another app. Close it and try again.",
          )
        } else {
          setCameraError(
            error instanceof Error
              ? error.message
              : "Camera access is unavailable. You can still upload a QR image.",
          )
        }
      })
    return () => {
      active = false
      stopScanner?.()
    }
  }, [mode, decodingUpload, cameraRetry])

  async function scanImage(file?: File) {
    if (!file) return
    setCameraError("")
    if (!file.type.startsWith("image/")) {
      setCameraError("Choose a valid image file containing a QR code.")
      if (uploadRef.current) uploadRef.current.value = ""
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setCameraError(
        "This image is larger than 10 MB. Choose a smaller QR image.",
      )
      if (uploadRef.current) uploadRef.current.value = ""
      return
    }
    setDecodingUpload(true)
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
      let result
      try {
        result = await reader.decodeFromImageElement(image)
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
        result = reader.decodeFromCanvas(canvas)
      }
      handlePayload(result.getText())
    } catch (error) {
      setCameraError(
        isQrDecodeMiss(error)
          ? "No QR code was found in that image."
          : error instanceof Error
            ? `Could not read the uploaded QR: ${error.message}`
            : "Could not read the uploaded QR.",
      )
    } finally {
      URL.revokeObjectURL(imageUrl)
      setDecodingUpload(false)
      if (uploadRef.current) uploadRef.current.value = ""
    }
  }

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={onClose}>
      <AccessibleDialog
        className="payment-sheet scanner-sheet"
        aria-label="QR scanner"
        onRequestClose={onClose}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <span className="sheet-handle" />
        <header className="sheet-header">
          <div>
            <span className="eyebrow">QR SCANNER</span>
            <h2>{mode === "scan" ? "Scan a QR" : "Merchant QR details"}</h2>
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={19} />
          </IconButton>
        </header>
        {mode === "scan" ? (
          <>
            <div className="scanner-camera">
              <video
                ref={videoRef}
                muted
                playsInline
                aria-label="Live QR scanner"
              />
              <span className="scanner-frame" aria-hidden="true" />
              <span className="scanner-hint">
                Scan a QRPH recipient or merchant code
              </span>
            </div>
            {cameraError && (
              <div className="inline-error" role="alert">
                <AlertCircle size={15} />
                <span>{cameraError}</span>
                <button
                  className="camera-retry"
                  onClick={() => {
                    setCameraError("")
                    setCameraRetry((retry) => retry + 1)
                  }}
                >
                  Retry camera
                </button>
              </div>
            )}
            {decodingUpload && (
              <p className="institution-list-state" role="status">
                <LoaderCircle className="spin" size={16} />
                Reading uploaded QR…
              </p>
            )}
            <input
              ref={uploadRef}
              className="scanner-file-input"
              type="file"
              accept="image/*"
              onChange={(event) => void scanImage(event.target.files?.[0])}
            />
            <Button
              variant="secondary"
              disabled={decodingUpload}
              onClick={() => uploadRef.current?.click()}
              icon={<Download size={17} />}
            >
              Upload a QR
            </Button>
          </>
        ) : (
          <div className="merchant-qr-details">
            <span className="merchant-qr-icon">
              <QrCode size={24} />
            </span>
            <strong>QRPH merchant code</strong>
            <dl className="detail-list">
              <div>
                <dt>Merchant</dt>
                <dd>{merchantQr?.merchantName || "Not provided"}</dd>
              </div>
              <div>
                <dt>Merchant ID</dt>
                <dd>{merchantQr?.merchantId || "Not provided"}</dd>
              </div>
              <div>
                <dt>Amount</dt>
                <dd>
                  {merchantQr?.amount
                    ? `${merchantQr.currency || "PHP"} ${merchantQr.amount.toLocaleString("en-PH", { minimumFractionDigits: 2 })}`
                    : "Variable amount"}
                </dd>
              </div>
              {merchantQr?.city && (
                <div>
                  <dt>City</dt>
                  <dd>{merchantQr.city}</dd>
                </div>
              )}
              {merchantQr?.reference && (
                <div>
                  <dt>Reference</dt>
                  <dd>{merchantQr.reference}</dd>
                </div>
              )}
            </dl>
            <p>
              Open GCash to review and authorize this payment. You can also
              scan the QR with any supported banking app.
            </p>
            <QrPaymentDisplay
              value={merchantQrPayload}
              institution={{ code: "GCASH", name: "GCash" }}
            />
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  if (navigator.share) {
                    await navigator.share({
                      title: "QRPH merchant payment",
                      text: merchantQrPayload,
                    })
                  } else {
                    await navigator.clipboard.writeText(merchantQrPayload)
                    setMerchantQrAction(
                      "QRPH payment code copied.",
                    )
                  }
                } catch {
                  setMerchantQrAction(
                    "Could not share the QR code. You can still scan it with another banking app.",
                  )
                }
              }}
            >
              Share QR code
            </Button>
            {merchantQrAction && <p role="status">{merchantQrAction}</p>}
            <Button
              variant="secondary"
              onClick={() => {
                setMerchantQr(null)
                setMerchantQrPayload("")
                setMerchantQrAction("")
                setCameraError("")
                setMode("scan")
              }}
            >
              Scan another QR
            </Button>
          </div>
        )}
      </AccessibleDialog>
    </div>
  )
}
