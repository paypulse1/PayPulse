import { useState, type FormEvent } from "react"
import { Capacitor } from "@capacitor/core"
import {
  AlertCircle,
  Copy,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react"
import {
  authorizeTransferWithPin,
  getCollectionRefundDetails,
  createTransfer,
  type CollectionRefundDetails,
  type Transaction,
  type TransferAuthorizationInput,
} from "./lib/swiftpay"
import type { TransferQrDetails } from "./lib/transferQr"
import TransferReceiptActions from "./TransferReceiptActions"
import { InstitutionLogo } from "./QrPaymentDisplay"
import { Button, IconButton } from "./AppPrimitives"
import AccessibleDialog from "./AccessibleDialog"
import { formatPeso, formatWalletMovement, StatusBadge } from "./MerchantDashboardPrimitives"

export function TransactionSheet({
  transaction,
  onClose,
  onComplete,
  onRepeatTransfer,
}: {
  transaction: Transaction
  onClose: () => void
  onComplete: () => void
  onRepeatTransfer: (details: TransferQrDetails) => void
}) {
  const [refundDetails, setRefundDetails] =
    useState<CollectionRefundDetails | null>(null)
  const [refundPin, setRefundPin] = useState("")
  const [refundLoading, setRefundLoading] = useState(false)
  const [refundSubmitting, setRefundSubmitting] = useState(false)
  const [refundError, setRefundError] = useState("")
  const [refundIdempotencyKey, setRefundIdempotencyKey] = useState(() =>
    crypto.randomUUID(),
  )

  async function copyReference() {
    await navigator.clipboard?.writeText(transaction.reference)
  }

  const isTransfer = transaction.numericAmount < 0
  const canRepeatTransfer =
    isTransfer &&
    !transaction.isRefund &&
    Boolean(
      transaction.institutionCode &&
        transaction.recipientName &&
        transaction.recipientAccountNumber,
    )
  const receipt = {
    amount: Math.abs(transaction.numericAmount),
    status: transaction.rawStatus,
    reference: transaction.reference,
    channel: transaction.channel,
    institutionName: transaction.institutionName || transaction.customer,
    recipientName: transaction.recipientName,
    accountNumber: transaction.recipientAccountNumber,
    remarks: transaction.remarks,
    sentVia: "PayPulse Wallet",
    refNo: transaction.reference,
    createdAt: transaction.createdAt || transaction.date,
  }

  function repeatTransfer() {
    if (
      !canRepeatTransfer ||
      !transaction.institutionCode ||
      !transaction.recipientName ||
      !transaction.recipientAccountNumber
    )
      return
    onRepeatTransfer({
      bank: transaction.institutionCode,
      accountNumber: transaction.recipientAccountNumber,
      fullName: transaction.recipientName,
      channel: transaction.channel === "PESONET" ? "PESONET" : "INSTAPAY",
    })
  }

  async function loadRefundDetails() {
    setRefundLoading(true)
    setRefundError("")
    try {
      const details = await getCollectionRefundDetails(transaction.id)
      if (Capacitor.isNativePlatform() && details.channel === "PESONET") {
        setRefundError(
          "This refund requires PESONet, which is available only when signed in through a web browser.",
        )
        return
      }
      setRefundDetails(details)
    } catch (requestError) {
      setRefundError(
        requestError instanceof Error
          ? requestError.message
          : "Could not verify refund eligibility.",
      )
    } finally {
      setRefundLoading(false)
    }
  }

  async function submitRefund(event: FormEvent) {
    event.preventDefault()
    if (!refundDetails) return
    setRefundSubmitting(true)
    setRefundError("")
    try {
      const authorizationInput: TransferAuthorizationInput = {
        ...refundDetails,
        idempotencyKey: refundIdempotencyKey,
        refundPaymentId: transaction.id,
      }
      const authorization = await authorizeTransferWithPin(
        authorizationInput,
        refundPin,
      )
      const result = await createTransfer({
        ...refundDetails,
        idempotencyKey: refundIdempotencyKey,
        stepUpToken: authorization.stepUpToken,
        refundPaymentId: transaction.id,
      })
      if (
        ["REJECTED", "ERROR", "FAILED", "CANCELED", "CANCELLED"].includes(
          result.status.toUpperCase(),
        )
      ) {
        setRefundError(
          result.message || "SwiftPay rejected the refund transfer.",
        )
        setRefundIdempotencyKey(crypto.randomUUID())
        return
      }
      onComplete()
      onClose()
    } catch (requestError) {
      setRefundError(
        requestError instanceof Error
          ? requestError.message
          : "Could not submit the refund transfer.",
      )
    } finally {
      setRefundSubmitting(false)
    }
  }

  const refundInProgress = [
    "REQUESTING",
    "PENDING",
    "OUTCOME_UNKNOWN",
  ].includes((transaction.refundStatus || "").toUpperCase())
  const refundCompleted = ["EXECUTED", "SUCCESS", "COMPLETED"].includes(
    (transaction.refundStatus || "").toUpperCase(),
  )

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={onClose}>
      <AccessibleDialog
        className="payment-sheet detail-sheet"
        aria-label="Transaction details"
        onRequestClose={onClose}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <span className="sheet-handle" />
        <header className="sheet-header">
          <div>
            <span className="eyebrow">TRANSACTION DETAILS</span>
            <h2>{transaction.customer}</h2>
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={19} />
          </IconButton>
        </header>
        <section className="transaction-detail-hero">
          {transaction.institutionCode && transaction.institutionName && (
            <InstitutionLogo
              institution={{
                code: transaction.institutionCode,
                name: transaction.institutionName,
                logoUrl: transaction.institutionLogoUrl,
              }}
              className="transaction-detail-logo"
            />
          )}
          <div>
            <div
              className={`detail-amount ${
                transaction.numericAmount >= 0 ? "credit" : "debit"
              }`}
            >
              {transaction.amount}
            </div>
            <StatusBadge status={transaction.status} />
          </div>
        </section>
        <dl className="detail-list">
          <div>
            <dt>
              {transaction.rawStatus === "MANUALLY_PAID"
                ? "Payment status"
                : "Provider status"}
            </dt>
            <dd>
              {transaction.rawStatus === "MANUALLY_PAID"
                ? "Manually verified by the PayPulse team"
                : transaction.rawStatus}
            </dd>
          </div>
          {transaction.walletAmount !== undefined &&
            transaction.walletAmount !== null && (
              <div>
                <dt>Total Amount</dt>
                <dd>{formatWalletMovement(transaction.walletAmount)}</dd>
              </div>
            )}
          <div>
            <dt>Channel</dt>
            <dd>{transaction.channel}</dd>
          </div>
          <div>
            <dt>Date</dt>
            <dd>{transaction.date}</dd>
          </div>
          <div>
            <dt>Description</dt>
            <dd>{transaction.description || "—"}</dd>
          </div>
          {transaction.recipientName && (
            <div>
              <dt>Recipient</dt>
              <dd>{transaction.recipientName}</dd>
            </div>
          )}
          {transaction.recipientAccountNumber && (
            <div>
              <dt>Account</dt>
              <dd>Ending {transaction.recipientAccountNumber.slice(-4)}</dd>
            </div>
          )}
          {transaction.remarks && (
            <div>
              <dt>Remarks</dt>
              <dd>{transaction.remarks}</dd>
            </div>
          )}
          <div>
            <dt>Reference</dt>
            <dd>
              <button onClick={copyReference}>
                {transaction.reference}
                <Copy size={14} />
              </button>
            </dd>
          </div>
        </dl>
        <p className="detail-note">
          <ShieldCheck size={15} /> Status Verified by PayPulse.
        </p>
        {isTransfer && (
          <div className="transaction-receipt-actions">
            {canRepeatTransfer && (
              <Button
                variant="secondary"
                icon={<RefreshCw size={15} />}
                onClick={repeatTransfer}
              >
                Repeat transfer
              </Button>
            )}
            <TransferReceiptActions
              receipt={receipt}
              className="receipt-action-buttons"
            />
          </div>
        )}
        {refundCompleted && (
          <div className="refund-status refund-status-complete">
            <ShieldCheck size={15} />
            Refund transfer completed.
          </div>
        )}
        {refundInProgress && (
          <div className="refund-status">
            <LoaderCircle size={15} className="spin" />
            Refund transfer is being processed. Check Wallet activity for its
            latest status.
          </div>
        )}
        {transaction.canRefund && !refundDetails && (
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} />}
            onClick={() => void loadRefundDetails()}
            disabled={refundLoading}
          >
            {refundLoading ? "Checking refund…" : "Refund to payer"}
          </Button>
        )}
        {refundDetails && (
          <form className="refund-confirmation" onSubmit={submitRefund}>
            <strong>Refund to the original payer</strong>
            <p>
              {formatPeso(refundDetails.amount)} will be transferred via{" "}
              {refundDetails.channel} to {refundDetails.fullName} ·{" "}
              {refundDetails.institutionCode}, account ending{" "}
              {refundDetails.accountNumber.slice(-4)}. The original collection
              fee remains charged; refund transfers have no fixed transfer fee.
            </p>
            <label>
              <span>Confirm with your MPIN</span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={4}
                pattern="[0-9]{4}"
                value={refundPin}
                onChange={(event) =>
                  setRefundPin(
                    event.target.value.replace(/\D/g, "").slice(0, 4),
                  )
                }
                required
              />
            </label>
            {refundError && (
              <div className="inline-error" role="alert">
                <AlertCircle size={14} />
                {refundError}
              </div>
            )}
            <Button
              type="submit"
              disabled={refundSubmitting || refundPin.length !== 4}
            >
              {refundSubmitting
                ? "Submitting refund…"
                : `Confirm refund · ${formatPeso(refundDetails.amount)}`}
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                setRefundDetails(null)
                setRefundPin("")
                setRefundError("")
              }}
            >
              Cancel
            </Button>
          </form>
        )}
        {!transaction.canRefund &&
          !refundInProgress &&
          !refundCompleted &&
          transaction.refundStatus && (
            <div className="refund-status">
              The previous refund transfer failed. This collection can be
              retried.
            </div>
          )}
        {refundError && !refundDetails && (
          <div className="inline-error" role="alert">
            <AlertCircle size={14} />
            {refundError}
          </div>
        )}
        <Button onClick={onClose}>Done</Button>
      </AccessibleDialog>
    </div>
  )
}
