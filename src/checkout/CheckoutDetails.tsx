import { CheckCircle2, Copy } from "lucide-react"
import {
  VIRTUAL_ACCOUNT_INSTITUTION_CODE,
  type PublicCheckout,
} from "../lib/swiftpay"
import QrPaymentDisplay from "../QrPaymentDisplay"
import VirtualAccountInformation from "../VirtualAccountInformation"
import {
  formatCheckoutAmountValue,
  getCheckoutInstructions,
  getCheckoutStatusPresentation,
  isInactiveCheckoutStatus,
  isPaidCheckoutStatus,
  isTerminalCheckoutStatus,
} from "./checkoutPresentation"

type CheckoutDetailsProps = {
  checkout: PublicCheckout
  error: string
  referenceCopied: boolean
  onCopyReference: () => void
}

export default function CheckoutDetails({
  checkout,
  error,
  referenceCopied,
  onCopyReference,
}: CheckoutDetailsProps) {
  const terminal = isTerminalCheckoutStatus(checkout.status)
  return (
    <>
      <CheckoutSummary checkout={checkout} />
      <CheckoutStatusBanner checkout={checkout} terminal={terminal} />
      <div className="checkout-payment-layout">
        <div className="checkout-payment-primary">
          <CheckoutPaymentPrimary checkout={checkout} />
        </div>
        <aside className="checkout-payment-details">
          {!terminal && <CheckoutInstructions checkout={checkout} />}
          <div className="checkout-reference">
            <span>Payment reference</span>
            <button
              type="button"
              onClick={onCopyReference}
              aria-label="Copy payment reference"
            >
              <code>{checkout.referenceNo}</code>
              {referenceCopied ? "Copied" : <Copy size={15} />}
            </button>
          </div>
          {error && <p className="checkout-inline-error">{error}</p>}
        </aside>
      </div>
    </>
  )
}

function CheckoutSummary({ checkout }: { checkout: PublicCheckout }) {
  return (
    <div className="checkout-summary">
      <span className="checkout-label">PAYMENT REQUEST</span>
      <h1 id="checkout-title">{checkout.title}</h1>
      <div className="checkout-total">
        {/* Separate text nodes keep the original glyph layout. */}
        <strong className="checkout-amount">
          {checkout.currency} {formatCheckoutAmountValue(checkout.amount)}
        </strong>
        <span className="checkout-currency-note">
          Pay the exact amount shown in PHP.
        </span>
      </div>
    </div>
  )
}

function CheckoutStatusBanner({
  checkout,
  terminal,
}: {
  checkout: PublicCheckout
  terminal: boolean
}) {
  const presentation = getCheckoutStatusPresentation(checkout)
  return (
    <>
      <div
        className={`checkout-status ${presentation.className}`}
        role="status"
      >
        {presentation.icon}
        <span>{presentation.label}</span>
      </div>
      {checkout.statusCheckUnavailable && !terminal && (
        <p className="checkout-status-note">
          You can still scan the QR, but keep this page open while status
          updates reconnect. Do not submit a second payment.
        </p>
      )}
    </>
  )
}

function CheckoutPaymentPrimary({ checkout }: { checkout: PublicCheckout }) {
  if (isPaidCheckoutStatus(checkout.status)) {
    return (
      <div className="checkout-complete">
        <CheckCircle2 size={42} />
        <strong>
          {checkout.status === "MANUALLY_PAID"
            ? "The merchant has verified and confirmed your payment."
            : "Thank you. Your payment is confirmed."}
        </strong>
        <span>You may close this page.</span>
      </div>
    )
  }
  if (checkout.status === "EXPIRED") {
    return (
      <div className="checkout-expired">
        Ask the merchant for a new payment request.
      </div>
    )
  }
  if (isInactiveCheckoutStatus(checkout.status)) {
    return (
      <div className="checkout-expired">
        This payment request is no longer active. Ask the merchant for help.
      </div>
    )
  }

  const virtualAccountReference = checkout.virtualAccountInfo?.referenceNo
  return (
    <>
      <h2 className="checkout-section-title">Scan to pay</h2>
      <QrPaymentDisplay
        value={checkout.qrCode}
        showBirLogo={checkout.isTaxInvoice}
        institution={
          checkout.institutionCode && checkout.institutionName
            ? {
                code: checkout.institutionCode,
                name: checkout.institutionName,
                logoUrl: checkout.institutionLogoUrl || undefined,
                deepLink: checkout.institutionDeepLink || undefined,
              }
            : undefined
        }
      />
      {checkout.institutionCode === VIRTUAL_ACCOUNT_INSTITUTION_CODE && (
        <VirtualAccountInformation
          information={checkout.virtualAccountInfo}
          showReference={
            Boolean(virtualAccountReference) &&
            virtualAccountReference !== checkout.referenceNo
          }
        />
      )}
    </>
  )
}

function CheckoutInstructions({ checkout }: { checkout: PublicCheckout }) {
  return (
    <div className="checkout-instructions">
      <h2 className="checkout-section-title">How to pay</h2>
      <ol>
        {getCheckoutInstructions(checkout).map((instruction, index) => (
          <li key={`${index}-${instruction}`}>
            <span>{instruction}</span>
          </li>
        ))}
      </ol>
      <p>
        Confirm the recipient and amount in your banking app before authorizing
        the payment.
      </p>
    </div>
  )
}
