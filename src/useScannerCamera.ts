import { useEffect, useRef, type RefObject } from "react"

function isDetectedQrUnreadable(error: unknown) {
  return (
    error instanceof Error &&
    ["ChecksumException", "FormatException"].includes(error.name)
  )
}

export function scannerCameraError(error: unknown) {
  if (
    error instanceof DOMException &&
    (error.name === "NotAllowedError" || error.name === "PermissionDeniedError")
  ) {
    return "Camera access was denied. Allow camera permission for PayPulse in your device settings, then try again."
  }

  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "No camera was found on this device. You can still upload a QR image."
  }

  if (error instanceof DOMException && error.name === "NotReadableError") {
    return "The camera is already in use by another app. Close it and try again."
  }

  return error instanceof Error
    ? error.message
    : "Camera access is unavailable. You can still upload a QR image."
}

export function useScannerCamera({
  videoRef,

  enabled,

  retry,

  onPayload,

  onError,
}: {
  videoRef: RefObject<HTMLVideoElement | null>

  enabled: boolean

  retry: number

  onPayload: (payload: string) => void

  onError: (message: string) => void
}) {
  const callbacks = useRef({ onPayload, onError })

  useEffect(() => {
    callbacks.current = { onPayload, onError }
  }, [onPayload, onError])

  useEffect(() => {
    if (!enabled || !videoRef.current) return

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

              callbacks.current.onError("")

              callbacks.current.onPayload(result.getText())
            } else if (isDetectedQrUnreadable(error)) {
              callbacks.current.onError(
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
        if (active) callbacks.current.onError(scannerCameraError(error))
      })

    return () => {
      active = false

      stopScanner?.()
    }
  }, [enabled, retry, videoRef])
}
