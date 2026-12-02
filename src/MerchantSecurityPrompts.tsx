import { useState, type FormEvent } from "react"
import {
  AlertCircle,
  Fingerprint,
  KeyRound,
  LoaderCircle,
  Lock,
  ShieldCheck,
} from "lucide-react"
import { setMerchantPin, type MerchantSecurityStatus } from "./lib/swiftpay"
import { Brand, Button } from "./AppPrimitives"
import AccessibleDialog from "./AccessibleDialog"

export function SecuritySetupScreen({
  initialStatus,
  onComplete,
  onSignOut,
}: {
  initialStatus: MerchantSecurityStatus
  onComplete: (status: MerchantSecurityStatus) => void
  onSignOut: () => void
}) {
  const [pin, setPin] = useState("")
  const [confirmPin, setConfirmPin] = useState("")
  const [status, setStatus] = useState(initialStatus)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function savePin(event: FormEvent) {
    event.preventDefault()
    if (pin !== confirmPin) {
      setError("The MPINs do not match.")
      return
    }
    setBusy(true)
    setError("")
    try {
      await setMerchantPin(pin)
      const nextStatus = { ...status, pinConfigured: true }
      setStatus(nextStatus)
      setPin("")
      setConfirmPin("")
      onComplete(nextStatus)
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not save your MPIN.",
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-screen">
      <div className="auth-brand">
        <Brand />
      </div>
      <section className="auth-card security-setup-card">
        <span className="auth-mark">
          <ShieldCheck size={26} />
        </span>
        <span className="eyebrow">SECURE YOUR ACCOUNT</span>
        <h1>Set up your MPIN</h1>
        <p>
          Create a four-digit MPIN for future sign-ins on this verified device
          and to approve every transfer.
        </p>
        {!status.pinConfigured ? (
          <form onSubmit={(event) => void savePin(event)}>
            <label>
              <span>Four-digit MPIN</span>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                autoComplete="new-password"
                value={pin}
                onChange={(event) =>
                  setPin(event.target.value.replace(/\D/g, "").slice(0, 4))
                }
                required
              />
            </label>
            <label>
              <span>Confirm MPIN</span>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                autoComplete="new-password"
                value={confirmPin}
                onChange={(event) =>
                  setConfirmPin(
                    event.target.value.replace(/\D/g, "").slice(0, 4),
                  )
                }
                required
              />
            </label>
            {error && (
              <div className="inline-error">
                <AlertCircle size={15} />
                {error}
              </div>
            )}
            <Button
              type="submit"
              disabled={busy || pin.length !== 4 || confirmPin.length !== 4}
              icon={
                busy ? (
                  <LoaderCircle className="spin" size={17} />
                ) : (
                  <KeyRound size={17} />
                )
              }
            >
              {busy ? "Saving MPIN…" : "Save MPIN"}
            </Button>
          </form>
        ) : (
          <div className="security-setup-complete">
            <ShieldCheck size={16} /> MPIN is set
          </div>
        )}
        {error && status.pinConfigured && (
          <div className="inline-error">
            <AlertCircle size={15} />
            {error}
          </div>
        )}
        <div className="auth-trust">
          <Lock size={15} />
          <span>
            Your MPIN is hashed on the backend and is required for future
            sign-ins and transfers.
          </span>
        </div>
        <Button type="button" variant="quiet" onClick={onSignOut}>
          Sign out
        </Button>
      </section>
    </main>
  )
}

export function BiometricEnrollmentPrompt({
  busy,
  error,
  onEnable,
  onSkip,
}: {
  busy: boolean
  error: string
  onEnable: () => void
  onSkip: () => void
}) {
  return (
    <div className="sheet-backdrop biometric-backdrop">
      <AccessibleDialog
        className="payment-sheet biometric-prompt"
        aria-labelledby="biometric-prompt-title"
        onRequestClose={busy ? undefined : onSkip}
      >
        <span className="sheet-handle" />
        <span className="biometric-prompt-icon">
          <Fingerprint size={25} />
        </span>
        <span className="eyebrow">OPTIONAL SIGN-IN</span>
        <h2 id="biometric-prompt-title">Set up biometric sign-in</h2>
        <p>
          Use your enrolled fingerprint or face to sign in on this device. Your
          MPIN is never stored; a device-bound key is protected by Android
          biometrics.
        </p>
        {error && (
          <div className="inline-error" role="alert">
            <AlertCircle size={15} />
            {error}
          </div>
        )}
        <Button
          disabled={busy}
          onClick={onEnable}
          icon={
            busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <Fingerprint size={17} />
            )
          }
        >
          {busy ? "Setting up…" : "Enable biometric sign-in"}
        </Button>
        <Button variant="quiet" disabled={busy} onClick={onSkip}>
          Not now
        </Button>
      </AccessibleDialog>
    </div>
  )
}
