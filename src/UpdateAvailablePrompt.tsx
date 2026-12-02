import { useState } from "react"
import { Browser } from "@capacitor/browser"
import { AlertCircle, Download, X } from "lucide-react"
import { Button, IconButton } from "./AppPrimitives"
import AccessibleDialog from "./AccessibleDialog"

export function UpdateAvailablePrompt({
  version,
  downloadUrl,
  onDismiss,
}: {
  version: string
  downloadUrl: string
  onDismiss: () => void
}) {
  const [error, setError] = useState("")

  async function openDownload() {
    setError("")
    try {
      await Browser.open({ url: downloadUrl })
    } catch (openError) {
      setError(
        openError instanceof Error
          ? openError.message
          : "Could not open the APK download.",
      )
    }
  }

  return (
    <div className="sheet-backdrop" role="presentation">
      <AccessibleDialog
        className="payment-sheet"
        aria-labelledby="app-update-title"
        onRequestClose={onDismiss}
      >
        <span className="sheet-handle" />
        <header className="sheet-header">
          <div>
            <span className="eyebrow">APP UPDATE</span>
            <h2 id="app-update-title">PayPulse {version} is ready</h2>
          </div>
          <IconButton label="Remind me later" onClick={onDismiss}>
            <X size={19} />
          </IconButton>
        </header>
        <p className="profile-info-note">
          Download the latest version to get improvements and fixes. Android
          will ask you to confirm installation; the update will not install
          silently.
        </p>
        {error && (
          <div className="inline-error" role="alert">
            <AlertCircle size={15} />
            {error}
          </div>
        )}
        <Button
          icon={<Download size={16} />}
          onClick={() => void openDownload()}
        >
          Download update
        </Button>
        <Button variant="secondary" onClick={onDismiss}>
          Remind me later
        </Button>
      </AccessibleDialog>
    </div>
  )
}
