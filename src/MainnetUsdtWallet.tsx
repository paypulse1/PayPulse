import {
  useEffect,
  lazy,
  useState,
  type FormEvent,
} from "react"
import QRCode from "qrcode"
import { Copy, Send } from "lucide-react"
import {
  getMerchantUsdtWallet,
  getMerchantUsdtDeposits,
  getMerchantUsdtWithdrawalConfig,
  getMerchantUsdtWithdrawalRequests,
  createMerchantUsdtWithdrawalRequest,
  type MerchantUsdtWallet,
  type MerchantUsdtDeposit,
  type MerchantUsdtWithdrawalConfig,
  type UsdtWithdrawalRequest,
} from "./lib/swiftpay"
import { parseUsdtAmount } from "./lib/tronLink"
import { Button } from "./AppPrimitives"
import { getUsdtServiceErrorMessage } from "./merchantAppUtils"

const UsdtDepositHistory = lazy(() => import("./UsdtDepositHistory"))
const UsdtStatus = lazy(() => import("./UsdtStatus"))

export function MainnetUsdtWallet({ refreshVersion }: { refreshVersion: number }) {
  const [wallet, setWallet] = useState<MerchantUsdtWallet | null>(null)
  const [deposits, setDeposits] = useState<MerchantUsdtDeposit[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [depositError, setDepositError] = useState("")
  const [depositMessage, setDepositMessage] = useState("")
  const [depositLoading, setDepositLoading] = useState(true)
  const [copyMessage, setCopyMessage] = useState("")
  const [depositQr, setDepositQr] = useState("")
  const [depositQrError, setDepositQrError] = useState("")
  const [withdrawalConfig, setWithdrawalConfig] =
    useState<MerchantUsdtWithdrawalConfig | null>(null)
  const [withdrawalConfigLoading, setWithdrawalConfigLoading] = useState(true)
  const [withdrawalConfigError, setWithdrawalConfigError] = useState("")
  const [withdrawalRequests, setWithdrawalRequests] =
    useState<UsdtWithdrawalRequest[]>([])
  const [withdrawalRequestsLoading, setWithdrawalRequestsLoading] =
    useState(true)
  const [withdrawalRequestsError, setWithdrawalRequestsError] = useState("")
  const [withdrawalAmount, setWithdrawalAmount] = useState("")
  const [withdrawalDestination, setWithdrawalDestination] = useState("")
  const [withdrawalPin, setWithdrawalPin] = useState("")
  const [withdrawalBusy, setWithdrawalBusy] = useState(false)
  const [withdrawalError, setWithdrawalError] = useState("")
  const [withdrawalSuccess, setWithdrawalSuccess] = useState("")

  useEffect(() => {
    let active = true
    setDepositQr("")
    setDepositQrError("")
    if (!wallet?.address || wallet.network !== "TRON_MAINNET") {
      return () => {
        active = false
      }
    }

    QRCode.toString(wallet.address, {
      type: "svg",
      errorCorrectionLevel: "M",
      margin: 2,
      color: { dark: "#10233f", light: "#ffffff" },
    })
      .then((svg) => {
        if (active) {
          setDepositQr(
            `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
          )
        }
      })
      .catch(() => {
        if (active) {
          setDepositQrError(
            "Could not create the deposit QR. Copy the address to your wallet instead.",
          )
        }
      })

    return () => {
      active = false
    }
  }, [wallet?.address, wallet?.network])

  async function loadWallet() {
    setLoading(true)
    setError("")
    try {
      setWallet(await getMerchantUsdtWallet())
    } catch (loadError) {
      setWallet(null)
      setError(
        getUsdtServiceErrorMessage(
          loadError,
          "Could not load the USDT mainnet wallet.",
        ),
      )
    } finally {
      setLoading(false)
    }
  }

  async function loadDeposits() {
    setDepositLoading(true)
    setDepositError("")
    try {
      const result = await getMerchantUsdtDeposits()
      setDeposits(result.deposits)
      setDepositMessage(result.message || "")
    } catch (loadError) {
      setDeposits([])
      setDepositError(
        getUsdtServiceErrorMessage(
          loadError,
          "Could not load confirmed USDT deposits.",
        ),
      )
    } finally {
      setDepositLoading(false)
    }
  }

  async function loadWithdrawalConfig() {
    setWithdrawalConfigLoading(true)
    setWithdrawalConfigError("")
    try {
      setWithdrawalConfig(await getMerchantUsdtWithdrawalConfig())
    } catch (loadError) {
      setWithdrawalConfig(null)
      setWithdrawalConfigError(
        getUsdtServiceErrorMessage(
          loadError,
          "Could not verify the USDT withdrawal setup.",
        ),
      )
    } finally {
      setWithdrawalConfigLoading(false)
    }
  }

  async function loadWithdrawalRequests() {
    setWithdrawalRequestsLoading(true)
    setWithdrawalRequestsError("")
    try {
      setWithdrawalRequests(await getMerchantUsdtWithdrawalRequests())
    } catch (loadError) {
      setWithdrawalRequestsError(
        getUsdtServiceErrorMessage(
          loadError,
          "Could not load USDT withdrawal requests.",
        ),
      )
    } finally {
      setWithdrawalRequestsLoading(false)
    }
  }

  useEffect(() => {
    void loadWallet()
    void loadDeposits()
    void loadWithdrawalConfig()
    void loadWithdrawalRequests()
  }, [refreshVersion])

  async function copyAddress() {
    if (!wallet?.address) return
    setCopyMessage("")
    try {
      await navigator.clipboard.writeText(wallet.address)
      setCopyMessage(
        "Deposit address copied. Send TRC20 USDT on TRON mainnet to receive funds.",
      )
    } catch {
      setCopyMessage("Could not copy the address. Select and copy it manually.")
    }
  }

  async function submitUsdtWithdrawal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!wallet?.address || !withdrawalConfig?.enabled) return

    const rawAmount = parseUsdtAmount(withdrawalAmount)
    const minimum = parseUsdtAmount(withdrawalConfig.minimum)
    const destination = withdrawalDestination.trim()
    if (rawAmount === null || minimum === null || rawAmount < minimum) {
      setWithdrawalError(
        `Enter an amount of at least ${withdrawalConfig.minimum} USDT.`,
      )
      return
    }
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(destination)) {
      setWithdrawalError("Enter a valid TRON mainnet destination address.")
      return
    }
    if (destination === wallet.address) {
      setWithdrawalError(
        "The destination must be different from your assigned wallet.",
      )
      return
    }
    if (!/^\d{4}$/.test(withdrawalPin)) {
      setWithdrawalError(
        "Enter your four-digit MPIN to authorize this withdrawal.",
      )
      return
    }

    setWithdrawalBusy(true)
    setWithdrawalError("")
    setWithdrawalSuccess("")
    try {
      const request = await createMerchantUsdtWithdrawalRequest({
        amount: withdrawalAmount.trim(),
        destination,
        pin: withdrawalPin,
      })
      setWithdrawalRequests((current) => [request, ...current])
      setWithdrawalPin("")
      setWithdrawalAmount("")
      setWithdrawalDestination("")
      setWithdrawalSuccess(
        "Your USDT withdrawal request was sent to Super Admin for review.",
      )
    } catch (requestError) {
      setWithdrawalError(
        requestError instanceof Error
          ? requestError.message
          : "Could not submit the USDT withdrawal.",
      )
    } finally {
      setWithdrawalBusy(false)
    }
  }

  const networkLabel = loading
    ? "CHECKING NETWORK"
    : !wallet
      ? "NETWORK UNAVAILABLE"
      : wallet.network === "TRON_SHASTA"
        ? "TESTNET · NO REAL FUNDS"
        : "TRON MAINNET"
  const addressNetworkLabel = loading
    ? "CHECKING NETWORK"
    : !wallet
      ? "NETWORK UNAVAILABLE"
      : wallet.network === "TRON_SHASTA"
        ? "TRON SHASTA TESTNET"
        : "TRC20 MAINNET"
  const canReceiveUsdt =
    Boolean(wallet?.address) && wallet?.network === "TRON_MAINNET"
  const canRequestUsdt = canReceiveUsdt && withdrawalConfig?.enabled === true

  return (
    <div className="crypto-wallet-screen">
      <section className="crypto-wallet" aria-labelledby="crypto-wallet-title">
        <header className="crypto-wallet-header">
          <div>
            <span className="eyebrow">TRON · TRC20 WALLET</span>
            <h2 id="crypto-wallet-title">USDT balance</h2>
          </div>
          <span
            className={`crypto-wallet-badge ${
              wallet?.network === "TRON_SHASTA"
                ? "testnet"
                : !wallet && !loading
                  ? "unavailable"
                  : ""
            }`}
          >
            {networkLabel}
          </span>
        </header>
        <section
          className="crypto-wallet-balance"
          aria-label="USDT balance and deposit address"
        >
          <div className="crypto-wallet-token">
            <span className="crypto-wallet-token-logo" aria-hidden="true">
              ₮
            </span>
            <div className="crypto-wallet-token-copy">
              <strong>Tether</strong>
              <span>USDT</span>
            </div>
          </div>
          <div className="crypto-wallet-balance-value">
            <span>Available on-chain</span>
            <strong>
              {loading
                ? "Loading…"
                : wallet?.balance === null || !wallet
                  ? "Unavailable"
                  : `${wallet.balance} USDT`}
            </strong>
          </div>
          <div className="crypto-wallet-address">
            <div className="crypto-wallet-address-heading">
              <span>Deposit address</span>
              <span className="crypto-wallet-network">
                {addressNetworkLabel}
              </span>
            </div>
            <div className="crypto-wallet-address-row">
              <strong className="crypto-wallet-address-value">
                {wallet?.address || (loading ? "Loading…" : "Not assigned")}
              </strong>
              <Button
                variant="secondary"
                className="crypto-wallet-copy-button"
                disabled={!canReceiveUsdt}
                icon={<Copy size={14} />}
                onClick={() => void copyAddress()}
              >
                Copy
              </Button>
            </div>
          </div>
        </section>
        {wallet?.activation && (
          <section
            className="crypto-activation"
            aria-label="Merchant service activation requirements"
          >
            <strong>
              {wallet.activation.fullyActivated
                ? "Merchant services activated"
                : "Complete service activation"}
            </strong>
            <p>
              This is separate from registration approval: sign-in and
              collections remain available. The PHP activation fee is debited
              from your merchant wallet and credited to Super Admin.
              Merchant payment transfers and API integrations unlock after the
              fee is paid and the USDT balance requirement is met. These
              requirements do not enable crypto trading or withdrawals.
            </p>
            <div className="crypto-activation-milestone">
              <span
                className={
                  wallet.activation.activationFee.complete ? "is-complete" : ""
                }
              >
                {wallet.activation.activationFee.complete ? "✓" : "1"}
              </span>
              <div>
                <strong>One-time PHP activation fee</strong>
                <small>
                  {wallet.activation.activationFee.complete
                    ? `PHP ${wallet.activation.activationFee.chargedAmount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} debited and credited to Super Admin`
                    : `PHP ${wallet.activation.activationFee.requiredAmount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} will be debited when available`}
                </small>
                {!wallet.activation.activationFee.complete &&
                  wallet.activation.activationFee.availableWalletBalance !==
                    null && (
                    <small>
                      Available merchant wallet balance: PHP{" "}
                      {wallet.activation.activationFee.availableWalletBalance.toLocaleString(
                        "en-PH",
                        { minimumFractionDigits: 2, maximumFractionDigits: 2 },
                      )}
                    </small>
                  )}
              </div>
            </div>
            <div className="crypto-activation-milestone">
              <span
                className={
                  wallet.activation.usdtBalance.complete ? "is-complete" : ""
                }
              >
                {wallet.activation.usdtBalance.complete ? "✓" : "2"}
              </span>
              <div>
                <strong>
                  Maintain at least 100 USDT after address assignment
                </strong>
                <small>
                  Qualifying balance:{" "}
                  {wallet.activation.usdtBalance.qualifyingBalance === null
                    ? "Unavailable"
                    : `${wallet.activation.usdtBalance.qualifyingBalance} USDT`}
                  {wallet.activation.usdtBalance.assignedAt
                    ? ` · assigned ${new Date(wallet.activation.usdtBalance.assignedAt).toLocaleDateString()}`
                    : ""}
                </small>
                {wallet.activation.usdtBalance.message && (
                  <small>{wallet.activation.usdtBalance.message}</small>
                )}
              </div>
            </div>
            {wallet.integrationEmailStatus === "failed" && (
              <p className="crypto-activation-error" role="status">
                Requirements are complete, but the API integration email could
                not be sent. Ask Super Admin to resend the guide.
              </p>
            )}
          </section>
        )}
      </section>
      <section
        className="crypto-wallet-operations"
        aria-labelledby="crypto-wallet-operations-title"
      >
        <header className="crypto-wallet-operations-header">
          <div>
            <span className="eyebrow">WALLET ACTIONS</span>
            <h3 id="crypto-wallet-operations-title">Receive and manage USDT</h3>
          </div>
          <span className="crypto-wallet-receive-status">
            {canReceiveUsdt ? "RECEIVING AVAILABLE" : "RECEIVING UNAVAILABLE"}
          </span>
        </header>
        <div
          className={`crypto-wallet-receive ${
            canReceiveUsdt ? "is-ready" : ""
          }`}
        >
          {canReceiveUsdt &&
            (depositQr ? (
              <div className="crypto-wallet-deposit-qr">
                <img
                  src={depositQr}
                  alt="QR code containing the assigned TRON USDT deposit address"
                />
                <span>Scan with your wallet</span>
              </div>
            ) : (
              <p
                className="crypto-wallet-qr-status"
                role={depositQrError ? "alert" : "status"}
              >
                {depositQrError || "Preparing deposit QR…"}
              </p>
            ))}
          <div className="crypto-wallet-receive-copy">
            <strong>Deposit USDT to this wallet</strong>
            <p>
              Send USDT from an external wallet using the TRON (TRC20) network.
              Only send USDT on this network.
            </p>
          </div>
          {!canReceiveUsdt && (
            <small>
              {!wallet?.address
                ? "A wallet address must be assigned before you can receive USDT."
                : "This is a testnet address. Ask the PayPulse team to assign a TRON mainnet address before sending real funds."}
            </small>
          )}
        </div>
        {(canRequestUsdt ||
          withdrawalConfigLoading ||
          withdrawalConfigError ||
          withdrawalRequests.length > 0) && (
          <section
            className="crypto-withdrawal"
            aria-labelledby="crypto-withdrawal-title"
          >
            <div className="crypto-wallet-unavailable-heading">
              <div>
                <span className="eyebrow">EXTERNAL TRANSFER</span>
                <h3 id="crypto-withdrawal-title">Transfer USDT</h3>
              </div>
              {canRequestUsdt && (
                <span className="crypto-wallet-receive-status">
                  TRANSFERING AVAILABLE
                </span>
              )}
            </div>
            {withdrawalConfigLoading ? (
              <p className="crypto-wallet-feedback" role="status">
                Checking withdrawal availability…
              </p>
            ) : withdrawalConfigError ? (
              <p
                className="crypto-wallet-feedback crypto-wallet-error"
                role="alert"
              >
                {withdrawalConfigError}
              </p>
            ) : !withdrawalConfig ? null : (
              <>
                {withdrawalConfig.enabled ? (
                  <>
                    <ol className="crypto-withdrawal-steps">
                      <li>
                        <span>1</span>
                        <div>
                          <strong>Send</strong>
                          <small>Fund your USDT</small>
                        </div>
                      </li>
                      <li>
                        <span>2</span>
                        <div>
                          <strong>Receive</strong>
                          <small>Track your Crypto</small>
                        </div>
                      </li>
                      <li>
                        <span>3</span>
                        <div>
                          <strong>Trade</strong>
                          <small>Earn with Trading</small>
                        </div>
                      </li>
                    </ol>
                    <form
                      className="crypto-withdrawal-form"
                      onSubmit={(event) => void submitUsdtWithdrawal(event)}
                    >
                      <label>
                        <span>Destination TRON address</span>
                        <input
                          autoComplete="off"
                          maxLength={34}
                          placeholder="TRON mainnet address (starts with T)"
                          required
                          value={withdrawalDestination}
                          onChange={(event) =>
                            setWithdrawalDestination(event.target.value)
                          }
                        />
                        <small>
                          Double-check the address before submitting.
                        </small>
                      </label>
                      <label>
                        <span>Amount (USDT)</span>
                        <input
                          inputMode="decimal"
                          min={withdrawalConfig.minimum}
                          placeholder="0.00"
                          required
                          step="0.000001"
                          type="number"
                          value={withdrawalAmount}
                          onChange={(event) =>
                            setWithdrawalAmount(event.target.value)
                          }
                        />
                        <small>
                          Minimum {withdrawalConfig.minimum} USDT. No maximum.
                        </small>
                      </label>
                      <label>
                        <span>Merchant MPIN</span>
                        <input
                          autoComplete="off"
                          inputMode="numeric"
                          maxLength={4}
                          minLength={4}
                          pattern="[0-9]{4}"
                          placeholder="4-digit MPIN"
                          required
                          type="password"
                          value={withdrawalPin}
                          onChange={(event) =>
                            setWithdrawalPin(
                              event.target.value.replace(/\D/g, "").slice(0, 4),
                            )
                          }
                        />
                      </label>
                      <Button
                        type="submit"
                        disabled={withdrawalBusy}
                        icon={<Send size={14} />}
                      >
                        {withdrawalBusy
                          ? "Transferring USDT…"
                          : "Transfer USDT"}
                      </Button>
                    </form>
                  </>
                ) : (
                  <p className="crypto-withdrawal-unavailable" role="status">
                    {withdrawalConfig.message ||
                      "Withdrawal requests are currently unavailable. Contact Super Admin for assistance."}
                  </p>
                )}
              </>
            )}
            {withdrawalError && (
              <p
                className="crypto-wallet-feedback crypto-wallet-error"
                role="alert"
              >
                {withdrawalError}
              </p>
            )}
            {withdrawalSuccess && (
              <p className="crypto-wallet-feedback" role="status">
                {withdrawalSuccess}
              </p>
            )}
            {withdrawalRequestsError && (
              <p
                className="crypto-wallet-feedback crypto-wallet-error"
                role="alert"
              >
                {withdrawalRequestsError}
              </p>
            )}
            {withdrawalRequestsLoading ? (
              <p className="crypto-wallet-feedback" role="status">
                Loading withdrawal requests…
              </p>
            ) : withdrawalRequests.length > 0 ? (
              <div className="crypto-withdrawal-history">
                <h4>Active withdrawal</h4>
                {withdrawalRequests.map((request) => (
                  <article
                    className={`crypto-withdrawal-request ${request.status.toLowerCase()}`}
                    key={request.id}
                  >
                    <div>
                      <strong>{request.amount} USDT</strong>
                      <UsdtStatus
                        context="withdrawal"
                        status={request.status}
                      />
                    </div>
                    <small>
                      To {request.destination} ·{" "}
                      {new Date(request.requestedAt).toLocaleString()}
                    </small>
                    {request.reviewedAt && request.status !== "PENDING" && (
                      <small>
                        Reviewed {new Date(request.reviewedAt).toLocaleString()}
                      </small>
                    )}
                    {request.rejectionReason && (
                      <small>Super Admin: {request.rejectionReason}</small>
                    )}
                    {request.transactionId && (
                      <a
                        href={`https://tronscan.org/#/transaction/${encodeURIComponent(request.transactionId)}`}
                        rel="noreferrer"
                        target="_blank"
                      >
                        View payout transaction
                      </a>
                    )}
                  </article>
                ))}
              </div>
            ) : null}
          </section>
        )}
        <section
          className="crypto-withdrawal"
          aria-labelledby="crypto-buy-sell-title"
        >
          <div className="crypto-wallet-unavailable-heading">
            <div>
              <span className="eyebrow">CRYPTO</span>
              <h3 id="crypto-buy-sell-title">Buy and sell USDT</h3>
            </div>
          </div>
          <p className="crypto-withdrawal-intro">
            Self-serve crypto trading is not active yet. Use the wallet flow
            above for deposits, withdrawals, and transfer review, then contact
            the PayPulse team for fiat or OTC assistance.
          </p>
        </section>
      </section>
      <UsdtDepositHistory
        deposits={deposits}
        loading={depositLoading}
        error={depositError}
        message={depositMessage}
      />
      {wallet?.network === "TRON_SHASTA" && (
        <p className="crypto-wallet-disclaimer">
          This address is marked as Shasta testnet and is not queried on
          mainnet. It must be deliberately reassigned after confirming the
          production address.
        </p>
      )}
      {loading && (
        <p className="crypto-wallet-feedback" role="status">
          Loading assigned wallet and mainnet balance…
        </p>
      )}
      {!loading && wallet?.message && (
        <p className="crypto-wallet-feedback" role="status">
          {wallet.message}
        </p>
      )}
      {copyMessage && (
        <p className="crypto-wallet-feedback" role="status">
          {copyMessage}
        </p>
      )}
      {error && (
        <p className="crypto-wallet-feedback crypto-wallet-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
