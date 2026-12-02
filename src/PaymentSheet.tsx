import { useEffect, useState, type FormEvent } from "react"
import { Capacitor } from "@capacitor/core"
import QRCode from "qrcode"
import {
  AlertCircle,
  Copy,
  Coins,
  Link2,
  QrCode,
  X,
} from "lucide-react"
import {
  createPaymentLink,
  VIRTUAL_ACCOUNT_INSTITUTION_CODE,
  clearPaymentLinkIdempotencyKey,
  getKrwPhpQuote,
  getPaymentEnvironment,
  getMerchantUsdtWallet,
  getPaymentLinkIdempotencyKey,
  getPaymentLinkStatus,
  resetPaymentLinkIdempotencyKey,
  type CurrencyQuote,
  type PaymentInstitution,
  type PaymentLinkResult,
} from "./lib/swiftpay"
import { parseUsdtAmount } from "./lib/tronLink"
import VirtualAccountInformation from "./VirtualAccountInformation"
import { APP_ROUTES, getPublicCheckoutOrigin } from "./lib/routes"
import QrPaymentDisplay from "./QrPaymentDisplay"
import InstitutionSelectionScreen from "./InstitutionSelectionScreen"
import { Button, IconButton } from "./AppPrimitives"
import AccessibleDialog from "./AccessibleDialog"
import { PaymentBrandingOverrides, useMerchantCheckoutBranding } from "./CheckoutBranding"
import { getUsdtServiceErrorMessage, isConfirmedPaymentStatus, isTerminalPaymentStatus } from "./merchantAppUtils"
import { PaymentLinkActions } from "./PaymentLinkActions"

export function PaymentSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("")
  const [amount, setAmount] = useState("")
  const [customerEmail, setCustomerEmail] = useState("")
  const [estimatedDeliveryDate, setEstimatedDeliveryDate] = useState("")
  const [currency, setCurrency] = useState<"PHP" | "KRW" | "USDT">("PHP")
  const [krwPhpQuote, setKrwPhpQuote] = useState<CurrencyQuote | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [result, setResult] = useState<PaymentLinkResult | "error" | null>(null)
  const [usdtCollection, setUsdtCollection] = useState<{
    address: string
    amount: string
    reference: string
    qr: string
    paymentUrl: string
  } | null>(null)
  const [usdtCollectionLoading, setUsdtCollectionLoading] = useState(false)
  const [usdtCollectionCopyMessage, setUsdtCollectionCopyMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    getPaymentLinkIdempotencyKey(),
  )
  const [paymentStatus, setPaymentStatus] = useState("")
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

  useEffect(() => {
    if (currency !== "KRW") {
      setKrwPhpQuote(null)
      setQuoteLoading(false)
      return
    }
    let active = true
    setQuoteLoading(true)
    setError("")
    getKrwPhpQuote()
      .then((quote) => {
        if (active) setKrwPhpQuote(quote)
      })
      .catch((requestError) => {
        if (active) {
          setKrwPhpQuote(null)
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Could not load the KRW/PHP rate.",
          )
        }
      })
      .finally(() => {
        if (active) setQuoteLoading(false)
      })
    return () => {
      active = false
    }
  }, [currency])

  useEffect(() => {
    if (!result || result === "error") return
    setPaymentStatus(result.status || "PENDING")
    if (isTerminalPaymentStatus(result.status || "")) return
    const timer = window.setInterval(async () => {
      try {
        const latest = await getPaymentLinkStatus(result.code)
        const status = latest.status || "PENDING"
        setPaymentStatus(status)
        if (isTerminalPaymentStatus(status)) window.clearInterval(timer)
      } catch {
        // Keep the checkout usable if a temporary status request fails.
      }
    }, 10_000)
    return () => window.clearInterval(timer)
  }, [result])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (currency !== "USDT" && (brandingLoading || brandingLoadError)) return
    if (currency === "USDT") {
      const amountInBaseUnits = parseUsdtAmount(amount)
      if (amountInBaseUnits === null || amountInBaseUnits <= 0n) {
        setError("Enter a valid USDT amount with up to 6 decimal places.")
        return
      }
      setUsdtCollectionLoading(true)
      setError("")
      try {
        const wallet = await getMerchantUsdtWallet()
        if (!wallet.address || wallet.network !== "TRON_MAINNET") {
          throw new Error(
            wallet.address
              ? "USDT collection requires an assigned TRON mainnet address."
              : "No USDT address has been assigned to this merchant yet.",
          )
        }
        const svg = await QRCode.toString(wallet.address, {
          type: "svg",
          errorCorrectionLevel: "M",
          margin: 2,
          color: { dark: "#10233f", light: "#ffffff" },
        })
        const paymentUrl = new URL(
          `${APP_ROUTES.checkout}/usdt`,
          getPublicCheckoutOrigin(
            window.location.hostname,
            window.location.origin,
            Capacitor.isNativePlatform(),
            getPaymentEnvironment(),
          ),
        )
        paymentUrl.searchParams.set("address", wallet.address)
        paymentUrl.searchParams.set("amount", amount)
        paymentUrl.searchParams.set("reference", name.trim())
        setUsdtCollection({
          address: wallet.address,
          amount,
          reference: name.trim(),
          qr: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
          paymentUrl: paymentUrl.toString(),
        })
      } catch (collectionError) {
        setError(
          getUsdtServiceErrorMessage(
            collectionError,
            "Could not load the assigned USDT collection address.",
          ),
        )
      } finally {
        setUsdtCollectionLoading(false)
      }
      return
    }
    setSelectingInstitution(true)
  }

  async function createCheckout(institution: PaymentInstitution) {
    if (brandingLoading || brandingLoadError) return
    const enteredAmount = Number(amount)
    const phpAmount =
      currency === "KRW" && krwPhpQuote
        ? Math.round(enteredAmount * krwPhpQuote.rate * 100) / 100
        : enteredAmount
    if (currency === "KRW" && !krwPhpQuote) return
    setSelectedInstitution(institution)
    setSubmitting(true)
    setError("")
    try {
      const description =
        currency === "KRW" && krwPhpQuote
          ? `${name} · ${enteredAmount.toLocaleString("en-US")} KRW @ ${krwPhpQuote.rate} PHP/KRW`
          : name
      const response = await createPaymentLink(
        {
          amount: phpAmount,
          description,
          customerEmail,
          estimatedDeliveryDate,
          institution,
          collectionAmountKrw: currency === "KRW" ? enteredAmount : undefined,
          branding,
        },
        idempotencyKey,
      )
      setResult(response)
      clearPaymentLinkIdempotencyKey()
    } catch (requestError) {
      const message =
        requestError instanceof Error
          ? requestError.message
          : "Could not create QR checkout."
      setError(message)
      if (
        !message.toLowerCase().includes("unknown") &&
        !message.toLowerCase().includes("reconcil")
      ) {
        setIdempotencyKey(resetPaymentLinkIdempotencyKey())
      }
      setResult("error")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={onClose}>
      <AccessibleDialog
        className="payment-sheet"
        aria-labelledby="sheet-title"
        onRequestClose={onClose}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <span className="sheet-handle" />
        <header className="sheet-header">
          <div>
            <span className="eyebrow">PayPulse · SELF-HOSTED CHECKOUT</span>
            <h2 id="sheet-title">
              {usdtCollection
                ? "USDT collection"
                : result
                  ? "Collection ready"
                  : selectingInstitution
                    ? "Choose payment app"
                    : "Collect payment"}
            </h2>
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={19} />
          </IconButton>
        </header>

        {usdtCollection ? (
          <div className="link-result">
            <div className="result-icon">
              <Coins size={25} />
            </div>
            <strong>Request {usdtCollection.amount} USDT</strong>
            <p>
              Ask the customer to send exactly this amount using TRON (TRC20).
              No collection fee is charged. Confirm the deposit in your USDT
              wallet before treating the payment as complete.
            </p>
            <div className="qr-preview-frame">
              <img
                className="qr-preview"
                src={usdtCollection.qr}
                alt="QR code containing the assigned TRON USDT collection address"
              />
            </div>
            <div className="usdt-collection-address">
              <span>Assigned TRON mainnet address</span>
              <strong>{usdtCollection.address}</strong>
              <Button
                variant="secondary"
                icon={<Copy size={15} />}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(usdtCollection.address)
                    setUsdtCollectionCopyMessage("Address copied.")
                  } catch {
                    setUsdtCollectionCopyMessage(
                      "Could not copy the address. Select and copy it manually.",
                    )
                  }
                }}
              >
                Copy address
              </Button>
              {usdtCollectionCopyMessage && (
                <small role="status">{usdtCollectionCopyMessage}</small>
              )}
            </div>
            <PaymentLinkActions url={usdtCollection.paymentUrl} />
            {usdtCollection.reference && (
              <p>Reference: {usdtCollection.reference}</p>
            )}
            <Button onClick={onClose}>Done</Button>
          </div>
        ) : result ? (
          <div className="link-result">
            {result === "error" ? (
              <>
                <div className="result-icon result-error">
                  <X size={23} />
                </div>
                <strong>Couldn’t create this checkout</strong>
                <p>{error}</p>
                {error.toLowerCase().includes("outcome is unknown") ? (
                  <Button variant="secondary" onClick={onClose}>
                    Close and check activity
                  </Button>
                ) : (
                  <Button onClick={() => setResult(null)}>Try again</Button>
                )}
              </>
            ) : (
              <>
                <div className="result-icon">
                  <QrCode size={25} />
                </div>
                <strong>Scan to collect payment</strong>
                <p>
                  {currency === "KRW"
                    ? `Collect KRW ${Number(amount).toLocaleString("en-US")} (about PHP ${Number(result.amount || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })} at the reference rate). Show this QR to the customer to scan.`
                    : `Show this QR or share the hosted payment link to collect PHP ${Number(result.amount || amount).toLocaleString("en-PH", { minimumFractionDigits: 2 })}.`}
                </p>
                {customerEmail.trim() && (
                  <p className="accepted-channels">
                    {result.requestEmailStatus === "queue_failed"
                      ? "The checkout was created, but the payment request email could not be queued. Share this link directly."
                        : result.requestEmailStatus === "not_required"
                          ? "Payment was already confirmed; no payment request was sent."
                          : result.requestEmailStatus === "sent"
                        ? `The payment request email was sent to ${customerEmail.trim()}. They’ll receive another email when payment is confirmed.`
                        : result.requestEmailStatus === "queued"
                          ? `The payment request email is queued for ${customerEmail.trim()}. They’ll receive another email when payment is confirmed.`
                          : `The payment request is ready to share with ${customerEmail.trim()}.`}
                  </p>
                )}
                <span
                  className={`payment-state state-${paymentStatus.toLowerCase()}`}
                >
                  {isConfirmedPaymentStatus(paymentStatus)
                    ? "Payment confirmed by SwiftPay"
                    : `Checkout status: ${paymentStatus || result.status || "PENDING"}`}
                </span>
                <QrPaymentDisplay
                  value={result.qrCode}
                  institution={selectedInstitution || undefined}
                />
                {selectedInstitution?.code ===
                  VIRTUAL_ACCOUNT_INSTITUTION_CODE && (
                  <VirtualAccountInformation
                    information={result.virtualAccountInfo}
                    showReference
                  />
                )}
                <PaymentLinkActions url={result.paymentUrl} />
                <Button onClick={onClose}>Done</Button>
              </>
            )}
          </div>
        ) : selectingInstitution ? (
          <InstitutionSelectionScreen
            onBack={() => setSelectingInstitution(false)}
            onConfirm={(institution) => void createCheckout(institution)}
            showKoreanQrApps={currency === "KRW"}
            busy={submitting}
            submissionError={error}
          />
        ) : (
          <form onSubmit={submit}>
            <div
              className="collection-currencies"
              role="group"
              aria-label="Collection currency"
            >
              <button
                type="button"
                className={currency === "PHP" ? "active" : ""}
                aria-pressed={currency === "PHP"}
                onClick={() => setCurrency("PHP")}
              >
                PHP
              </button>
              <button
                type="button"
                className={currency === "KRW" ? "active" : ""}
                aria-pressed={currency === "KRW"}
                onClick={() => setCurrency("KRW")}
              >
                KRW
              </button>
              <button
                type="button"
                className={currency === "USDT" ? "active" : ""}
                aria-pressed={currency === "USDT"}
                onClick={() => setCurrency("USDT")}
              >
                USDT
              </button>
            </div>
            <label>
              <span>Reference or note</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Invoice 1048"
                maxLength={160}
                required
              />
            </label>
            <label>
              <span>Amount in {currency}</span>
              <div className="amount-field">
                <span>
                  {currency === "KRW" ? "₩" : currency === "USDT" ? "₮" : "₱"}
                </span>
                <input
                  type="number"
                  min={currency === "USDT" ? "0.000001" : "1"}
                  step={
                    currency === "KRW"
                      ? "1"
                      : currency === "USDT"
                        ? "0.000001"
                        : "0.01"
                  }
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0.00"
                  required
                />
                <small>{currency}</small>
              </div>
            </label>
            {currency !== "USDT" && (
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
            )}
            {currency !== "USDT" && (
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
            )}
            {currency !== "USDT" && (
              <PaymentBrandingOverrides
                branding={branding}
                setBranding={setBranding}
                brandingLoading={brandingLoading}
                brandingLoadError={brandingLoadError}
                retryBranding={retryBranding}
              />
            )}
            {currency === "KRW" && (
              <div className="currency-quote" aria-live="polite">
                {quoteLoading ? (
                  <span>Loading live KRW/PHP reference rate…</span>
                ) : krwPhpQuote ? (
                  <>
                    <strong>
                      {amount && Number(amount) > 0
                        ? `≈ PHP ${(Number(amount) * krwPhpQuote.rate).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : `1 KRW = PHP ${krwPhpQuote.rate.toFixed(5)}`}
                    </strong>
                    <span>
                      {krwPhpQuote.source} · published{" "}
                      {new Date(krwPhpQuote.updatedAt).toLocaleString()}. This
                      is a reference rate, not a guaranteed real-time SwiftPay
                      rate. Checkout and settlement are in PHP; the payer’s
                      final conversion may differ.
                    </span>
                  </>
                ) : (
                  <span>
                    {error ||
                      "KRW collection is unavailable until a live exchange rate can be loaded."}
                  </span>
                )}
              </div>
            )}
            {currency === "USDT" && error && (
              <div className="inline-error" role="alert">
                <AlertCircle size={15} />
                {error}
              </div>
            )}
            <Button
              type="submit"
              className="sheet-submit"
              disabled={
                submitting ||
                usdtCollectionLoading ||
                (currency !== "USDT" &&
                  (brandingLoading ||
                    Boolean(brandingLoadError) ||
                    (currency === "KRW" && (!krwPhpQuote || quoteLoading))))
              }
              icon={
                currency === "USDT" ? <QrCode size={18} /> : <Link2 size={18} />
              }
            >
              {usdtCollectionLoading
                ? "Loading assigned address…"
                : currency === "USDT"
                  ? "Show USDT payment details"
                  : submitting
                    ? "Creating checkout…"
                    : "Create QR and payment link"}
            </Button>
          </form>
        )}
      </AccessibleDialog>
    </div>
  )
}
