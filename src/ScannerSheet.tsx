import { useRef, useState } from "react"

import { AlertCircle, Download, LoaderCircle, QrCode, X } from "lucide-react"

import type { MerchantQrDetails, TransferQrDetails } from "./lib/transferQr"

import { parseScannedQr } from "./lib/transferQr"

import {
  decodeScannerImage,
  scannerImageError,
  validateScannerImage,
} from "./lib/scannerImage"

import { useScannerCamera } from "./useScannerCamera"

import QrPaymentDisplay from "./QrPaymentDisplay"

import { Button, IconButton } from "./AppPrimitives"

import AccessibleDialog from "./AccessibleDialog"

import { MerchantQrPayment } from "./MerchantQrPayment"

export function ScannerSheet({
  onClose,

  onTransferQr,
  balance,
  transferFeeFixed,
  merchantEmail,
  biometricEnabled,
  onComplete,
}: {
  onClose: () => void

  onTransferQr: (details: TransferQrDetails) => void
  balance: number
  transferFeeFixed: number
  merchantEmail: string
  biometricEnabled: boolean
  onComplete: () => void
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

  useScannerCamera({
    videoRef,

    enabled: mode === "scan" && !decodingUpload,

    retry: cameraRetry,

    onPayload: handlePayload,

    onError: setCameraError,
  })

  async function scanImage(file?: File) {
    if (!file) return

    setCameraError("")

    const validationError = validateScannerImage(file)

    if (validationError) {
      setCameraError(validationError)

      if (uploadRef.current) uploadRef.current.value = ""

      return
    }

    setDecodingUpload(true)

    try {
      handlePayload(await decodeScannerImage(file))
    } catch (error) {
      setCameraError(scannerImageError(error))
    } finally {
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
        ) : merchantQr?.payment && !merchantQr.unsupportedReason ? (
          <MerchantQrPayment
            merchant={merchantQr}
            balance={balance}
            transferFeeFixed={transferFeeFixed}
            merchantEmail={merchantEmail}
            biometricEnabled={biometricEnabled}
            onComplete={onComplete}
            onDone={onClose}
          />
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
              Open GCash to review and authorize this payment. You can also scan
              the QR with any supported banking app.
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

                    setMerchantQrAction("QRPH payment code copied.")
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
