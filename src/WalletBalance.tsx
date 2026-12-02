import { useEffect, useState } from "react"
import {
  AlertCircle,
  CreditCard,
  Send,
  ShieldCheck,
  WalletCards,
} from "lucide-react"
import {
  createMerchantFloatingTransferRequest,
  getMerchantPayoutAccount,
  type DashboardData,
  type MerchantPayoutAccount,
} from "./lib/swiftpay"
import { Button } from "./AppPrimitives"
import { AvailableBalanceCard, formatPeso } from "./MerchantDashboardPrimitives"

export function WalletBalancePanel({
  data,
  balanceVisible,
  onToggleBalanceVisibility,
  onWithdraw,
}: {
  data: DashboardData
  balanceVisible: boolean
  onToggleBalanceVisibility: () => void
  onWithdraw: () => void
}) {
  return (
    <AvailableBalanceCard
      data={data}
      balanceVisible={balanceVisible}
      onToggleBalanceVisibility={onToggleBalanceVisibility}
      onWithdraw={onWithdraw}
    />
  )
}

export function WalletFloatingBalanceCard({
  data,
  balanceVisible,
  refreshVersion,
}: {
  data: DashboardData
  balanceVisible: boolean
  refreshVersion: number
}) {
  const [payoutAccount, setPayoutAccount] =
    useState<MerchantPayoutAccount | null>(null)
  const [payoutAccountLoading, setPayoutAccountLoading] = useState(true)
  const [payoutAccountError, setPayoutAccountError] = useState("")
  const [requestError, setRequestError] = useState("")
  const [requestMessage, setRequestMessage] = useState("")
  const [requestSubmitting, setRequestSubmitting] = useState(false)
  const collectionTargetKrw = 1_000_000
  const currentCollectionsKrw = Math.max(0, data.cumulativeKrwCollections)
  const collectionProgress = Math.min(
    100,
    (currentCollectionsKrw / collectionTargetKrw) * 100,
  )
  const formatKrw = (amount: number) =>
    `₩${Math.floor(amount).toLocaleString("en-US")}`
  const [availableToRequest, setAvailableToRequest] = useState(() =>
    Math.max(0, data.availableFloatingBalance - data.transferFeeFixed),
  )
  const maxRequestAmount = Math.min(
    availableToRequest,
    Math.max(
      0,
      Math.floor(
        (data.availableFloatingBalance - data.transferFeeFixed) * 100,
      ) / 100,
    ),
  )
  const thresholdReached = currentCollectionsKrw >= collectionTargetKrw
  const unlocked = data.paymentEnvironment === "production" && thresholdReached

  useEffect(() => {
    let active = true
    setPayoutAccountLoading(true)
    setPayoutAccountError("")
    getMerchantPayoutAccount()
      .then((account) => {
        if (active) setPayoutAccount(account)
      })
      .catch((error) => {
        if (active)
          setPayoutAccountError(
            error instanceof Error
              ? error.message
              : "Could not load the saved payout account.",
          )
      })
      .finally(() => {
        if (active) setPayoutAccountLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshVersion])

  useEffect(() => {
    setAvailableToRequest(
      Math.max(0, data.availableFloatingBalance - data.transferFeeFixed),
    )
  }, [data.availableFloatingBalance, data.transferFeeFixed, refreshVersion])

  async function submitTransferRequest() {
    setRequestError("")
    setRequestMessage("")
    const amount = maxRequestAmount
    if (amount <= 0) return
    setRequestSubmitting(true)
    try {
      await createMerchantFloatingTransferRequest({ amount })
      setAvailableToRequest((available) =>
        Math.max(0, available - amount - data.transferFeeFixed),
      )
      setRequestMessage(
        `${formatPeso(amount)} payout request sent to the PayPulse team for review.`,
      )
    } catch (error) {
      setRequestError(
        error instanceof Error
          ? error.message
          : "Could not submit transfer request.",
      )
    } finally {
      setRequestSubmitting(false)
    }
  }

  return (
    <section className="floating-balance-card">
      <div className="floating-balance-heading">
        <span className="wallet-ledger-icon">
          <WalletCards size={18} aria-hidden="true" />
        </span>
        <div>
          <strong>Unsettled Funds</strong>
        </div>
      </div>
      <div className="floating-balance-values">
        <div>
          <small>Total balance</small>
          <strong>
            {balanceVisible ? data.internalWalletBalance : "₱ ••••••"}
          </strong>
        </div>
      </div>
      <div
        className="collection-progress"
        aria-label={`Maintained KRW Collections: ${formatKrw(currentCollectionsKrw)} of ${formatKrw(collectionTargetKrw)}`}
      >
        <p>
          Maintained KRW Collections{" "}
          <strong>
            {balanceVisible ? formatKrw(currentCollectionsKrw) : "₩ ••••••"}
          </strong>
          <span> / {formatKrw(collectionTargetKrw)}</span>
        </p>
        <div
          className="collection-progress-track"
          role="progressbar"
          aria-label="Maintained KRW collections toward the live-wallet unlock threshold"
          aria-valuemin={0}
          aria-valuemax={collectionTargetKrw}
          aria-valuenow={Math.min(
            collectionTargetKrw,
            Math.floor(currentCollectionsKrw),
          )}
        >
          <span style={{ width: `${collectionProgress}%` }} />
        </div>
      </div>
      <div
        className="unsettled-payout-account"
        aria-label="Saved payout bank account"
      >
        <CreditCard size={17} aria-hidden="true" />
        <div>
          <strong>Payout account</strong>
          {payoutAccountLoading ? (
            <small>Loading saved account…</small>
          ) : payoutAccount?.accountNumber ? (
            <>
              <span>{payoutAccount.bankName}</span>
              <small>
                {payoutAccount.accountName} ····{" "}
                {payoutAccount.accountNumber.slice(-4)}
              </small>
            </>
          ) : (
            <small>
              {payoutAccountError ||
                "No payout account saved. Contact the PayPulse team."}
            </small>
          )}
        </div>
      </div>
      <div
        className={`unsettled-unlock-status ${
          unlocked ? "unsettled-unlock-status-ready" : ""
        }`}
        role="status"
      >
        <ShieldCheck size={16} />
        <p>
          {unlocked
            ? "Unlocked for this merchant. Progress reflects your own completed collections and remaining ledger balance. The PayPulse team will transfer your unsettled funds separately."
            : data.paymentEnvironment !== "production"
              ? "This progress reflects your merchant's own collections and available ledger balance. You can request a floating-balance transfer before the threshold if PayPulse-provided funds are available. This is a sandbox environment."
              : "Keep at least 1,000,000 KRW from Alipay+ collections in your live wallet to release and transfer unsettled funds into your PHP wallet."}
        </p>
      </div>
      <section
        className="unsettled-request-section"
        aria-label="Request payout"
      >
        <Button
          icon={<Send size={16} />}
          onClick={() => void submitTransferRequest()}
          disabled={requestSubmitting || maxRequestAmount <= 0}
        >
          {requestSubmitting ? "Requesting…" : "Request Payout"}
        </Button>
        {requestError && (
          <div className="inline-error" role="alert">
            <AlertCircle size={15} />
            {requestError}
          </div>
        )}
        {requestMessage && (
          <p className="unsettled-request-success" role="status">
            {requestMessage}
          </p>
        )}
      </section>
    </section>
  )
}
