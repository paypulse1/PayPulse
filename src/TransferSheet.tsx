import { useEffect, useMemo, useState } from "react"
import { Capacitor } from "@capacitor/core"
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Fingerprint,
  KeyRound,
  LoaderCircle,
  Search,
  Send,
  ShieldCheck,
  X,
} from "lucide-react"
import {
  ApiError,
  authorizeTransferWithPin,
  createTransfer,
  getPaymentEnvironment,
  getInstitutions,
  authorizeTransferWithBiometric,
  type Institution,
  type TransferResult,
  type TransferAuthorizationInput,
} from "./lib/swiftpay"
import type { TransferQrDetails } from "./lib/transferQr"
import TransferReceiptActions from "./TransferReceiptActions"
import { readBiometricSecret } from "./lib/biometric"
import { InstitutionLogo } from "./QrPaymentDisplay"
import { Button, IconButton } from "./AppPrimitives"
import AccessibleDialog from "./AccessibleDialog"
import useBalanceVisibility from "./useBalanceVisibility"
import { formatPeso } from "./MerchantDashboardPrimitives"
import {
  acquireTransferIntent,
  clearTransferIntent,
  markTransferIntentSubmitted,
} from "./lib/transferIntent"

export function TransferSheet({
  balance,
  transferFeeFixed,
  merchantEmail,
  biometricEnabled,
  onClose,
  onComplete,
  initialValues,
}: {
  balance: number
  transferFeeFixed: number
  merchantEmail: string
  biometricEnabled: boolean
  onClose: () => void
  onComplete: () => void
  initialValues?: TransferQrDetails
}) {
  const { balanceVisible } = useBalanceVisibility()
  const pesonetAvailable = !Capacitor.isNativePlatform()
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [bank, setBank] = useState("")
  const [bankSearch, setBankSearch] = useState("")
  const [bankPickerOpen, setBankPickerOpen] = useState(false)
  const [banksLoading, setBanksLoading] = useState(true)
  const [banksError, setBanksError] = useState("")
  const [bankLoadAttempt, setBankLoadAttempt] = useState(0)
  const [channel, setChannel] = useState<"INSTAPAY" | "PESONET">(
    initialValues?.channel === "PESONET" && pesonetAvailable
      ? "PESONET"
      : "INSTAPAY",
  )
  const [name, setName] = useState(initialValues?.fullName || "")
  const [account, setAccount] = useState(initialValues?.accountNumber || "")
  const [amount, setAmount] = useState(
    initialValues?.amount ? String(initialValues.amount) : "",
  )
  const [remarks, setRemarks] = useState("Bank transfer")
  const [reviewing, setReviewing] = useState(false)
  const [authorizing, setAuthorizing] = useState(false)
  const [usingPin, setUsingPin] = useState(false)
  const [pin, setPin] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<TransferResult | null>(null)
  const [receiptDetails, setReceiptDetails] = useState<{
    amount: number
    feeAmount: number
    totalAmount: number
    channel: "INSTAPAY" | "PESONET"
    institutionName: string
    accountNumber: string
    recipientName: string
    remarks: string
    reference: string
    status: string
    createdAt: string
  } | null>(null)
  useEffect(() => {
    setBanksLoading(true)
    setBanksError("")
    getInstitutions()
      .then((items) => {
        setInstitutions(items)
        const requestedBank = initialValues?.bank.trim().toLowerCase()
        const matchedBank = requestedBank
          ? items.find(
              (item) =>
                item.code.toLowerCase() === requestedBank ||
                item.name.trim().toLowerCase() === requestedBank,
            )
          : undefined
        setBank(
          matchedBank?.code || (initialValues ? "" : items[0]?.code || ""),
        )
        if (initialValues && !matchedBank)
          setError(
            `The QR bank “${initialValues.bank}” is not supported for transfers. Choose a bank to continue.`,
          )
      })
      .catch((requestError) => {
        setBanksError(
          requestError instanceof Error
            ? requestError.message
            : "Could not load banks",
        )
      })
      .finally(() => setBanksLoading(false))
  }, [bankLoadAttempt, initialValues])

  async function submitWithAuthorization(
    authorize: (input: TransferAuthorizationInput) => Promise<{ stepUpToken: string }>,
  ) {
    if (!pesonetAvailable && channel === "PESONET") {
      setError("PESONet transfers are available only in a web browser.")
      return
    }
    setBusy(true)
    setError("")
    try {
      const details = {
        amount: Number(amount),
        channel,
        institutionCode: bank,
        accountNumber: account,
        fullName: name,
        remarks,
      }
      const intent = await acquireTransferIntent(
        merchantEmail,
        getPaymentEnvironment(),
        ["bank-transfer", details],
      )
      const transferAuthorization = { ...details, idempotencyKey: intent.key }
      const authorization = await authorize(transferAuthorization)
      await markTransferIntentSubmitted(intent)
      const response = await createTransfer({
        ...transferAuthorization,
        stepUpToken: authorization.stepUpToken,
      })
      if (!response.outcomeUnknown) await clearTransferIntent(intent)
      setResult(response)
      setReceiptDetails({
        amount: Number(amount),
        feeAmount: transferFeeFixed,
        totalAmount: Number(amount) + transferFeeFixed,
        channel,
        institutionName: selectedBank?.name || bank,
        accountNumber: account,
        recipientName: name,
        remarks,
        reference: response.referenceNo || response.id || "Not provided",
        status: response.status,
        createdAt: new Date().toISOString(),
      })
      onComplete()
    } catch (requestError) {
      const message =
        requestError instanceof ApiError &&
        requestError.status === 400 &&
        requestError.message === "Request failed (400)"
          ? "We cannot complete your request at this time. Please try again later."
          : requestError instanceof Error
            ? requestError.message
            : "Transfer failed"
      setError(message)
    } finally {
      setBusy(false)
    }
  }

  function submitWithPin() {
    return submitWithAuthorization((input) =>
      authorizeTransferWithPin(input, pin),
    )
  }

  function submitWithBiometric() {
    return submitWithAuthorization(async (input) => {
      const secret = await readBiometricSecret(merchantEmail, "transfer")
      return authorizeTransferWithBiometric(input, secret)
    })
  }

  const selectedBank = institutions.find((item) => item.code === bank)
  const filteredInstitutions = useMemo(() => {
    const query = bankSearch.trim().toLowerCase()
    if (!query) return institutions
    return institutions.filter((item) =>
      `${item.name} ${item.code}`.toLowerCase().includes(query),
    )
  }, [bankSearch, institutions])
  const invalidAmount =
    Number(amount) <= 0 || Number(amount) + transferFeeFixed > balance
  const channelAvailable =
    channel === "INSTAPAY"
      ? selectedBank?.instapayEnabled !== false
      : pesonetAvailable && selectedBank?.pesonetEnabled !== false
  function selectBank(code: string) {
    const institution = institutions.find((item) => item.code === code)
    setBank(code)
    setBankSearch("")
    setBankPickerOpen(false)
    setError("")
    if (
      channel === "INSTAPAY" &&
      institution?.instapayEnabled === false &&
      pesonetAvailable &&
      institution.pesonetEnabled
    ) {
      setChannel("PESONET")
    } else if (
      channel === "PESONET" &&
      institution?.pesonetEnabled === false &&
      institution.instapayEnabled
    ) {
      setChannel("INSTAPAY")
    }
  }

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={onClose}>
      <AccessibleDialog
        className="payment-sheet"
        aria-label="Bank transfer"
        onRequestClose={onClose}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <span className="sheet-handle" />
        <header className="sheet-header">
          <div>
            <span className="eyebrow">BANK TRANSFER</span>
            <h2>
              {result
                ? "Transfer submitted"
                : bankPickerOpen
                  ? "Choose a bank or wallet"
                  : reviewing
                    ? authorizing
                      ? "Verify transfer"
                      : "Review transfer"
                    : "Send money"}
            </h2>
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={19} />
          </IconButton>
        </header>
        {result ? (
          <div className="link-result">
            <div className="result-icon">
              <Send size={23} />
            </div>
            <strong>
              {result.outcomeUnknown
                ? "Outcome needs review"
                : [
                      "REJECTED",
                      "ERROR",
                      "FAILED",
                      "CANCELED",
                      "CANCELLED",
                    ].includes(result.status.toUpperCase())
                  ? "Transfer not sent"
                  : ["EXECUTED", "SUCCESS", "COMPLETED"].includes(
                        result.status.toUpperCase(),
                      )
                    ? "Transfer settled"
                    : "Transfer accepted for processing"}
            </strong>
            <p>
              {result.outcomeUnknown
                ? "The provider response was ambiguous. Do not retry until the transfer is reconciled."
                : [
                      "REJECTED",
                      "ERROR",
                      "FAILED",
                      "CANCELED",
                      "CANCELLED",
                    ].includes(result.status.toUpperCase())
                  ? result.message || "SwiftPay rejected the transfer."
                  : ["EXECUTED", "SUCCESS", "COMPLETED"].includes(
                        result.status.toUpperCase(),
                      )
                    ? result.message || "SwiftPay confirmed settlement."
                    : result.message ||
                      "Provider acceptance is not final settlement. Track the terminal status in Wallet activity."}
            </p>
            <span className="payment-state">Status: {result.status}</span>
            {receiptDetails &&
              !result.outcomeUnknown &&
              ![
                "REJECTED",
                "ERROR",
                "FAILED",
                "CANCELED",
                "CANCELLED",
              ].includes(result.status.toUpperCase()) && (
                <>
                  <dl className="detail-list">
                    <div>
                      <dt>Amount</dt>
                      <dd>{formatPeso(receiptDetails.amount)}</dd>
                    </div>
                    <div>
                      <dt>Reference</dt>
                      <dd>{receiptDetails.reference}</dd>
                    </div>
                    <div>
                      <dt>Recipient</dt>
                      <dd>{receiptDetails.recipientName}</dd>
                    </div>
                    <div>
                      <dt>Institution</dt>
                      <dd>{receiptDetails.institutionName}</dd>
                    </div>
                    <div>
                      <dt>Account</dt>
                      <dd>Ending {receiptDetails.accountNumber.slice(-4)}</dd>
                    </div>
                    <div>
                      <dt>Network</dt>
                      <dd>{receiptDetails.channel}</dd>
                    </div>
                    <div>
                      <dt>Date</dt>
                      <dd>
                        {new Date(receiptDetails.createdAt).toLocaleString()}
                      </dd>
                    </div>
                  </dl>
                  <TransferReceiptActions
                    receipt={receiptDetails}
                    className="result-actions receipt-action-buttons"
                  />
                </>
              )}
            <Button onClick={onClose}>Done</Button>
          </div>
        ) : bankPickerOpen ? (
          <section
            className="bank-selection"
            aria-label="Choose transfer destination"
          >
            <button
              type="button"
              className="institution-back"
              onClick={() => {
                setBankPickerOpen(false)
                setBankSearch("")
              }}
            >
              <ChevronLeft size={16} /> Back to transfer
            </button>
            <p className="bank-selection-note">
              Choose where you’re sending money. Available transfer networks are
              shown for each destination.
            </p>
            <label className="bank-picker-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={bankSearch}
                onChange={(event) => setBankSearch(event.target.value)}
                placeholder="Search banks or wallets"
                aria-label="Search banks or wallets"
                autoFocus
              />
            </label>
            {banksError ? (
              <div className="bank-load-error" role="alert">
                <span>{banksError}</span>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBankLoadAttempt((attempt) => attempt + 1)}
                >
                  Try again
                </Button>
              </div>
            ) : banksLoading ? (
              <div className="bank-picker-empty" role="status">
                <LoaderCircle className="spin" size={16} /> Loading banks and
                wallets…
              </div>
            ) : (
              <div
                className="bank-selection-list"
                role="listbox"
                aria-label="Supported banks and wallets"
              >
                {filteredInstitutions.length > 0 ? (
                  filteredInstitutions.map((item) => {
                    const supportsInstapay = item.instapayEnabled !== false
                    const supportsPesonet =
                      pesonetAvailable && item.pesonetEnabled !== false
                    const unavailable = !supportsInstapay && !supportsPesonet
                    return (
                      <button
                        key={item.code}
                        type="button"
                        role="option"
                        aria-selected={item.code === bank}
                        className="bank-selection-option"
                        disabled={unavailable}
                        onClick={() => selectBank(item.code)}
                      >
                        <InstitutionLogo
                          institution={item}
                          className="institution-selection-logo"
                        />
                        <span className="institution-option-copy">
                          <strong>{item.name}</strong>
                          <small>
                            {unavailable
                              ? pesonetAvailable
                                ? "Transfers unavailable"
                                : "Not available in app"
                              : [
                                  supportsInstapay && "InstaPay",
                                  supportsPesonet && "PESONet",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                          </small>
                        </span>
                        {item.code === bank && (
                          <ShieldCheck
                            className="bank-selection-check"
                            size={17}
                            aria-label="Selected"
                          />
                        )}
                        {!unavailable && item.code !== bank && (
                          <ChevronRight size={16} aria-hidden="true" />
                        )}
                      </button>
                    )
                  })
                ) : (
                  <p className="bank-picker-empty">
                    {banksLoading
                      ? "Loading banks and wallets…"
                      : "No banks or wallets match your search."}
                  </p>
                )}
              </div>
            )}
            <p className="bank-selection-footnote">
              <ShieldCheck size={14} /> Transfer availability depends on the
              selected bank and network.
            </p>
          </section>
        ) : reviewing ? (
          <div className="transfer-review">
            <div className="transfer-step-heading">
              <span>Step 2 of 2</span>
              <strong>
                {authorizing
                  ? biometricEnabled && !usingPin
                    ? "Confirm with biometrics"
                    : "Verify with your MPIN"
                  : "Review before sending"}
              </strong>
              <small>
                {authorizing
                  ? biometricEnabled && !usingPin
                    ? "Your enrolled biometric securely authorizes this transfer."
                    : "Your MPIN securely authorizes this transfer."
                  : "Check the recipient and account details carefully. Transfers may not be reversible."}
              </small>
            </div>
            <div className="review-total">
              <span>You’re sending</span>
              <strong>
                ₱
                {Number(amount).toLocaleString("en-PH", {
                  minimumFractionDigits: 2,
                })}
              </strong>
            </div>
            <dl className="detail-list">
              <div>
                <dt>Recipient</dt>
                <dd>{name}</dd>
              </div>
              <div>
                <dt>Bank</dt>
                <dd>{selectedBank?.name}</dd>
              </div>
              <div>
                <dt>Account number</dt>
                <dd>{account}</dd>
              </div>
              <div>
                <dt>Transfer network</dt>
                <dd>{channel === "INSTAPAY" ? "InstaPay" : "PESONet"}</dd>
              </div>
              {remarks.trim() && (
                <div>
                  <dt>Remarks</dt>
                  <dd>{remarks.trim()}</dd>
                </div>
              )}
              <div>
                <dt>Transfer fee</dt>
                <dd>{formatPeso(transferFeeFixed)}</dd>
              </div>
              <div>
                <dt>Total wallet debit</dt>
                <dd>{formatPeso(Number(amount) + transferFeeFixed)}</dd>
              </div>
            </dl>
            {error && (
              <div className="inline-error" role="alert">
                <AlertCircle size={15} />
                {error}
              </div>
            )}
            {!authorizing ? (
              <div className="result-actions">
                <Button variant="secondary" onClick={() => setReviewing(false)}>
                  Back
                </Button>
                <Button
                  disabled={busy}
                  onClick={() => {
                    setAuthorizing(true)
                    setUsingPin(false)
                    setError("")
                  }}
                  icon={<ShieldCheck size={16} />}
                >
                  {biometricEnabled
                    ? "Continue to biometrics"
                    : "Continue to MPIN"}
                </Button>
              </div>
            ) : (
              <div className="transfer-authorization">
                {biometricEnabled && !usingPin ? (
                  <>
                    <p>Approve this transfer with your enrolled biometric.</p>
                    <Button
                      disabled={busy}
                      onClick={() => void submitWithBiometric()}
                      icon={
                        busy ? (
                          <LoaderCircle className="spin" size={16} />
                        ) : (
                          <Fingerprint size={16} />
                        )
                      }
                    >
                      {busy
                        ? "Verifying…"
                        : "Verify with biometrics and send"}
                    </Button>
                    <button
                      type="button"
                      className="authorization-back"
                      disabled={busy}
                      onClick={() => {
                        setUsingPin(true)
                        setError("")
                      }}
                    >
                      Use MPIN instead
                    </button>
                  </>
                ) : (
                  <>
                    <p>Enter your MPIN to approve this transfer.</p>
                    <label>
                      <span>Four-digit MPIN</span>
                      <input
                        type="password"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{4}"
                        maxLength={4}
                        value={pin}
                        onChange={(event) =>
                          setPin(
                            event.target.value.replace(/\D/g, "").slice(0, 4),
                          )
                        }
                      />
                    </label>
                    <Button
                      disabled={busy || pin.length !== 4}
                      onClick={() => void submitWithPin()}
                      icon={
                        busy ? (
                          <LoaderCircle className="spin" size={16} />
                        ) : (
                          <KeyRound size={16} />
                        )
                      }
                    >
                      {busy ? "Verifying…" : "Verify MPIN and send"}
                    </Button>
                    {biometricEnabled && (
                      <button
                        type="button"
                        className="authorization-back"
                        disabled={busy}
                        onClick={() => {
                          setPin("")
                          setUsingPin(false)
                          setError("")
                        }}
                      >
                        Use biometrics instead
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  className="authorization-back"
                  disabled={busy}
                  onClick={() => {
                    setAuthorizing(false)
                    setUsingPin(false)
                    setPin("")
                    setError("")
                  }}
                >
                  Back to transfer details
                </button>
              </div>
            )}
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              setReviewing(true)
            }}
          >
            <div className="transfer-step-heading">
              <span>Step 1 of 2</span>
              <strong>Enter transfer details</strong>
              <small>
                Choose a destination and confirm the recipient information.
              </small>
            </div>
            {error && (
              <div className="inline-error" role="alert">
                <AlertCircle size={15} />
                {error}
              </div>
            )}
            <div className="bank-picker">
              <span className="bank-picker-label" id="transfer-bank-label">
                Bank or wallet
              </span>
              <button
                type="button"
                className="bank-picker-trigger"
                aria-labelledby="transfer-bank-label"
                aria-haspopup="dialog"
                disabled={banksLoading || Boolean(banksError)}
                onClick={() => setBankPickerOpen(true)}
              >
                <span className="bank-picker-name">
                  {selectedBank && (
                    <InstitutionLogo
                      key={selectedBank.code}
                      institution={selectedBank}
                      className="bank-picker-logo"
                    />
                  )}
                  {banksLoading
                    ? "Loading banks…"
                    : selectedBank?.name || "Choose a bank or wallet"}
                </span>
                <span className="bank-picker-trigger-action">
                  {selectedBank ? "Change" : "Choose"}{" "}
                  <ChevronRight size={16} />
                </span>
              </button>
            </div>
            <div className="transfer-field-group">
              <span className="bank-picker-label">Transfer network</span>
              <div className="rail-selector">
                {(pesonetAvailable
                  ? ["INSTAPAY", "PESONET"] as const
                  : ["INSTAPAY"] as const
                ).map((item) => {
                  const available =
                    item === "INSTAPAY"
                      ? selectedBank?.instapayEnabled !== false
                      : pesonetAvailable &&
                        selectedBank?.pesonetEnabled !== false
                  const networkName =
                    item === "INSTAPAY" ? "InstaPay" : "PESONet"
                  return (
                    <button
                      key={item}
                      type="button"
                      className={channel === item ? "active" : ""}
                      aria-label={`${networkName} — ${
                        item === "INSTAPAY"
                          ? "real-time transfers"
                          : "batch bank transfers"
                      }`}
                      aria-pressed={channel === item}
                      onClick={() => setChannel(item)}
                      disabled={!selectedBank || !available}
                    >
                      <span className="transfer-network-logo-frame">
                        <img
                          src={`/bank-logos/${
                            item === "INSTAPAY" ? "instapay" : "pesonet"
                          }.png`}
                          alt=""
                          aria-hidden="true"
                        />
                      </span>
                      <small>
                        {item === "INSTAPAY"
                          ? "Real-time transfers"
                          : "Batch bank transfers"}
                      </small>
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="transfer-recipient-fields">
              <label>
                <span>Recipient full name</span>
                <input
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Name on bank account"
                  required
                />
              </label>
              <label>
                <span>Account number</span>
                <input
                  inputMode="numeric"
                  autoComplete="off"
                  value={account}
                  onChange={(event) =>
                    setAccount(event.target.value.replace(/\D/g, ""))
                  }
                  placeholder="Enter account number"
                  required
                />
              </label>
            </div>
            <label className="transfer-amount-label">
              <span>
                Amount{" "}
                <small>
                  Available {balanceVisible ? formatPeso(balance) : "₱ ••••••"}
                </small>
              </span>
              <div className="amount-field">
                <span>₱</span>
                <input
                  type="number"
                  min="1"
                  max={Math.max(0, balance - transferFeeFixed)}
                  step=".01"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0.00"
                  required
                />
                <small>PHP</small>
              </div>
            </label>
            <small className="transfer-fee-note">
              Transfer Fee: {formatPeso(transferFeeFixed)}
            </small>
            <label>
              <span>Remarks</span>
              <input
                value={remarks}
                onChange={(event) =>
                  setRemarks(event.target.value.slice(0, 80))
                }
                maxLength={80}
                required
                placeholder="What is this transfer for?"
              />
            </label>
            {invalidAmount && amount && (
              <div className="inline-error">
                <AlertCircle size={15} />
                Enter an amount that leaves enough balance for the transfer fee.
              </div>
            )}
            <Button
              type="submit"
              disabled={
                banksLoading ||
                Boolean(banksError) ||
                invalidAmount ||
                !bank ||
                !channelAvailable ||
                !account.trim() ||
                !name.trim() ||
                !remarks.trim()
              }
            >
              Review transfer <ChevronRight size={16} />
            </Button>
          </form>
        )}
      </AccessibleDialog>
    </div>
  )
}
