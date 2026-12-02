import { useEffect, useState, type FormEvent } from "react"
import { AlertCircle, Link2, X } from "lucide-react"
import {
  createPaymentLink,
  clearPaymentLinkIdempotencyKey,
  getPaymentLinkIdempotencyKey,
  getPaymentLinkStatus,
  resetPaymentLinkIdempotencyKey,
  type PaymentInstitution,
  type PaymentLinkResult,
} from "./lib/swiftpay"
import QrPaymentDisplay from "./QrPaymentDisplay"
import InstitutionSelectionScreen from "./InstitutionSelectionScreen"
import { Button, IconButton } from "./AppPrimitives"
import AccessibleDialog from "./AccessibleDialog"
import { PaymentBrandingOverrides, useMerchantCheckoutBranding } from "./CheckoutBranding"
import { isConfirmedPaymentStatus, isTerminalPaymentStatus } from "./merchantAppUtils"
import { PaymentLinkActions } from "./PaymentLinkActions"

export function PaymentLinkSheet({ onClose }: { onClose: () => void }) {
  const [amount, setAmount] = useState("")
  const [description, setDescription] = useState("")
  const [customerEmail, setCustomerEmail] = useState("")
  const [estimatedDeliveryDate, setEstimatedDeliveryDate] = useState("")
  const [url, setUrl] = useState("")
  const [qrCode, setQrCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [code, setCode] = useState("")
  const [paymentStatus, setPaymentStatus] = useState("")
  const [requestEmailStatus, setRequestEmailStatus] =
    useState<PaymentLinkResult["requestEmailStatus"]>()
  const [selectingInstitution, setSelectingInstitution] = useState(false)
  const [selectedInstitution, setSelectedInstitution] =
    useState<PaymentInstitution | null>(null)
  const {
    branding,
    setBranding,
    brandingLoading,
    brandingLoadError,
    retryBranding,
  } = useMerchantCheckoutBranding()
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    getPaymentLinkIdempotencyKey(),
  )

  useEffect(() => {
    if (!code) return
    const timer = window.setInterval(async () => {
      try {
        const latest = await getPaymentLinkStatus(code)
        const status = latest.status || "PENDING"
        setPaymentStatus(status)
        if (isTerminalPaymentStatus(status)) window.clearInterval(timer)
      } catch {
        // Keep the QR visible while a temporary status request is unavailable.
      }
    }, 10_000)
    return () => window.clearInterval(timer)
  }, [code])
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (brandingLoading || brandingLoadError) return
    setSelectingInstitution(true)
  }
  async function createCheckout(institution: PaymentInstitution) {
    if (brandingLoading || brandingLoadError) return
    setSelectedInstitution(institution)
    setBusy(true)
    setError("")
    try {
      const result = await createPaymentLink(
        {
          amount: Number(amount),
          description,
          customerEmail,
          estimatedDeliveryDate,
          institution,
          branding,
        },
        idempotencyKey,
      )
      setUrl(result.paymentUrl)
      setQrCode(result.qrCode || "")
      setCode(result.code)
      setPaymentStatus(result.status || "PENDING")
      setRequestEmailStatus(result.requestEmailStatus)
      clearPaymentLinkIdempotencyKey()
    } catch (requestError) {
      const message =
        requestError instanceof Error
          ? requestError.message
          : "Could not create QR checkout"
      setError(message)
      if (
        !message.toLowerCase().includes("unknown") &&
        !message.toLowerCase().includes("reconcil")
      ) {
        setIdempotencyKey(resetPaymentLinkIdempotencyKey())
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={onClose}>
      <AccessibleDialog
        className="payment-sheet"
        aria-label="Create payment link"
        onRequestClose={onClose}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <span className="sheet-handle" />
        <header className="sheet-header">
          <div>
            <span className="eyebrow">SELF-HOSTED CHECKOUT</span>
            <h2>
              {url
                ? "Payment link ready"
                : selectingInstitution
                  ? "Choose payment app"
                  : "Create payment link"}
            </h2>
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={19} />
          </IconButton>
        </header>
        {url ? (
          <div className="link-result">
            <div className="result-icon">
              <Link2 size={23} />
            </div>
            <strong>Payment link ready</strong>
            <p>Share this PayPulse-hosted checkout page with your customer.</p>
            {customerEmail.trim() && (
              <p className="accepted-channels">
                {requestEmailStatus === "queue_failed"
                  ? "The checkout was created, but the payment request email could not be queued. Share this link directly."
                  : requestEmailStatus === "not_required"
                    ? "Payment was already confirmed; no payment request was sent."
                    : requestEmailStatus === "sent"
                    ? `The payment request email was sent to ${customerEmail.trim()}. They’ll receive another email when payment is confirmed.`
                    : requestEmailStatus === "queued"
                      ? `The payment request email is queued for ${customerEmail.trim()}. They’ll receive another email when payment is confirmed.`
                      : `The payment request is ready to share with ${customerEmail.trim()}.`}
              </p>
            )}
            <span
              className={`payment-state state-${paymentStatus.toLowerCase()}`}
            >
              {isConfirmedPaymentStatus(paymentStatus)
                ? "Payment confirmed by SwiftPay"
                : `Checkout status: ${paymentStatus || "PENDING"}`}
            </span>
            <PaymentLinkActions url={url} />
            <QrPaymentDisplay
              value={qrCode}
              institution={selectedInstitution || undefined}
            />
            <Button variant="quiet" onClick={onClose}>
              Done
            </Button>
          </div>
        ) : selectingInstitution ? (
          <InstitutionSelectionScreen
            onBack={() => setSelectingInstitution(false)}
            onConfirm={(institution) => void createCheckout(institution)}
            busy={busy}
            submissionError={error}
          />
        ) : (
          <form onSubmit={submit}>
            <label>
              <span>Description</span>
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                required
              />
            </label>
            <label>
              <span>Fixed amount</span>
              <div className="amount-field">
                <span>₱</span>
                <input
                  type="number"
                  min="1"
                  step=".01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  required
                />
                <small>PHP</small>
              </div>
            </label>
            <label>
              <span>
                Customer email <small>(optional)</small>
              </span>
              <input
                type="email"
                value={customerEmail}
                onChange={(event) => {
                  const nextEmail = event.target.value
                  setCustomerEmail(nextEmail)
                  if (!nextEmail.trim()) setEstimatedDeliveryDate("")
                }}
                placeholder="customer@example.com"
                autoComplete="email"
                maxLength={254}
              />
            </label>
            <label>
              <span>
                Estimated delivery date{" "}
                <small>(optional, for physical orders)</small>
              </span>
              <input
                type="date"
                value={estimatedDeliveryDate}
                min={new Date().toISOString().slice(0, 10)}
                disabled={!customerEmail.trim()}
                onChange={(event) =>
                  setEstimatedDeliveryDate(event.target.value)
                }
              />
            </label>
            <PaymentBrandingOverrides
              branding={branding}
              setBranding={setBranding}
              brandingLoading={brandingLoading}
              brandingLoadError={brandingLoadError}
              retryBranding={retryBranding}
            />
            {error && (
              <div className="inline-error">
                <AlertCircle size={15} />
                {error}
              </div>
            )}
            <Button
              type="submit"
              disabled={busy || brandingLoading || Boolean(brandingLoadError)}
            >
              {busy ? "Creating…" : "Create payment link"}
            </Button>
          </form>
        )}
      </AccessibleDialog>
    </div>
  )
}
