import { useState } from "react"

import { AlertCircle, KeyRound, LoaderCircle, QrCode } from "lucide-react"

import { Button } from "./AppPrimitives"

import { formatPeso } from "./MerchantDashboardPrimitives"

import TransferReceiptActions from "./TransferReceiptActions"

import { readBiometricSecret } from "./lib/biometric"

import {
  authorizeTransferWithBiometric,
  authorizeTransferWithPin,
  getPaymentEnvironment,
  payMerchantQr,
  type TransferAuthorizationInput,
  type TransferResult,
} from "./lib/swiftpay"

import type { MerchantQrDetails } from "./lib/transferQr"
import {
  acquireTransferIntent,
  clearTransferIntent,
  markTransferIntentSubmitted,
} from "./lib/transferIntent"

const failedStatuses = ["REJECTED", "ERROR", "FAILED", "CANCELED", "CANCELLED"]

const settledStatuses = ["EXECUTED", "SUCCESS", "COMPLETED"]

export function MerchantQrPayment({
  merchant,

  balance,

  transferFeeFixed,

  merchantEmail,

  biometricEnabled,

  onComplete,

  onDone,
}: {
  merchant: MerchantQrDetails

  balance: number

  transferFeeFixed: number

  merchantEmail: string

  biometricEnabled: boolean

  onComplete: () => void

  onDone: () => void
}) {
  const payment = merchant.payment

  const fixedAmount = merchant.amount

  const [amountInput, setAmountInput] = useState("")

  const [step, setStep] = useState<"review" | "authorize" | "receipt">("review")

  const [usingPin, setUsingPin] = useState(!biometricEnabled)

  const [pin, setPin] = useState("")

  const [busy, setBusy] = useState(false)

  const [error, setError] = useState("")

  const [result, setResult] = useState<TransferResult | null>(null)

  const [paidAt, setPaidAt] = useState("")

  const amount = fixedAmount ?? Number(amountInput)

  const merchantName = merchant.merchantName || "QRPH merchant"

  const total = amount + transferFeeFixed

  const invalidAmount =
    !Number.isFinite(amount) || amount <= 0 || total > balance

  if (!payment || merchant.unsupportedReason) {
    return (
      <div className="merchant-qr-details">
        <span className="merchant-qr-icon">
          <QrCode size={24} />
        </span>
        <strong>{merchantName}</strong>
        <div className="inline-error" role="alert">
          <AlertCircle size={15} />
          {merchant.unsupportedReason ||
            "This QR Ph code can’t be paid from PayPulse."}
        </div>
        <Button variant="secondary" onClick={onDone}>
          Scan another QR
        </Button>
      </div>
    )
  }

  const details = {
    amount,

    channel: "INSTAPAY" as const,

    institutionCode: payment.institutionCode,

    accountNumber: payment.merchantCreditAccountNumber,

    fullName: merchantName,

    remarks: "QRPH payment",

    merchantQr: payment,
  }

  async function pay(authorize: (input: TransferAuthorizationInput) => Promise<{ stepUpToken: string }>) {
    if (!payment) return

    setBusy(true)

    setError("")

    try {
      const intent = await acquireTransferIntent(
        merchantEmail,
        getPaymentEnvironment(),
        ["merchant-qr", details],
      )
      const authorization = { ...details, idempotencyKey: intent.key }
      const { stepUpToken } = await authorize(authorization)
      await markTransferIntentSubmitted(intent)

      const response = await payMerchantQr({
        amount,

        institutionCode: authorization.institutionCode,

        accountNumber: authorization.accountNumber,

        fullName: authorization.fullName,

        remarks: authorization.remarks,

        idempotencyKey: intent.key,

        stepUpToken,

        merchantQr: payment,
      })

      if (!response.outcomeUnknown) await clearTransferIntent(intent)

      setResult(response)

      setPaidAt(new Date().toISOString())

      setStep("receipt")

      onComplete()
    } catch (requestError) {
      const message =
        requestError instanceof Error ? requestError.message : "Payment failed"

      setError(message)

    } finally {
      setBusy(false)
    }
  }

  const payWithPin = () =>
    pay((input) => authorizeTransferWithPin(input, pin))

  const payWithBiometric = () =>
    pay(async (input) =>
      authorizeTransferWithBiometric(
        input,

        await readBiometricSecret(merchantEmail, "transfer"),
      ),
    )

  if (step === "receipt" && result) {
    const status = result.status.toUpperCase()

    const failed = failedStatuses.includes(status)

    const settled = settledStatuses.includes(status)

    return (
      <div className="link-result">
        <strong>
          {result.outcomeUnknown
            ? "Outcome needs review"
            : failed
              ? "Payment not sent"
              : settled
                ? "Payment successful"
                : "Payment accepted for processing"}
        </strong>
        <p>
          {result.outcomeUnknown
            ? "The provider response was ambiguous. Do not retry until the payment is reconciled."
            : result.message ||
              (failed
                ? "SwiftPay rejected the payment."
                : settled
                  ? "SwiftPay confirmed settlement."
                  : "Track the final status in Wallet activity.")}
        </p>
        <span className="payment-state">Status: {result.status}</span>
        {!result.outcomeUnknown && !failed && (
          <>
            <dl className="detail-list">
              <div>
                <dt>Merchant</dt>
                <dd>{merchantName}</dd>
              </div>
              <div>
                <dt>Amount</dt>
                <dd>{formatPeso(amount)}</dd>
              </div>
              <div>
                <dt>Reference</dt>
                <dd>{result.referenceNo || result.id || "Not provided"}</dd>
              </div>
            </dl>
            <TransferReceiptActions
              receipt={{
                amount,

                feeAmount: transferFeeFixed,

                totalAmount: total,

                channel: "INSTAPAY",

                institutionName: "QR Ph merchant",

                accountNumber: payment.merchantCreditAccountNumber,

                recipientName: merchantName,

                remarks: details.remarks,

                reference: result.referenceNo || result.id || "Not provided",

                status: result.status,

                createdAt: paidAt,
              }}
              className="result-actions receipt-action-buttons"
            />
          </>
        )}
        <Button onClick={onDone}>Done</Button>
      </div>
    )
  }

  return (
    <div className="merchant-qr-details">
      <span className="merchant-qr-icon">
        <QrCode size={24} />
      </span>
      <strong>Pay merchant</strong>
      {error && (
        <div className="inline-error" role="alert">
          <AlertCircle size={15} />
          {error}
        </div>
      )}
      <dl className="detail-list">
        <div>
          <dt>Merchant</dt>
          <dd>{merchantName}</dd>
        </div>
        {merchant.city && (
          <div>
            <dt>City</dt>
            <dd>{merchant.city}</dd>
          </div>
        )}
        {merchant.reference && (
          <div>
            <dt>Reference</dt>
            <dd>{merchant.reference}</dd>
          </div>
        )}
        <div>
          <dt>Fee</dt>
          <dd>{formatPeso(transferFeeFixed)}</dd>
        </div>
      </dl>
      {step === "review" ? (
        <>
          {fixedAmount ? (
            <dl className="detail-list">
              <div>
                <dt>Amount</dt>
                <dd>{formatPeso(fixedAmount)}</dd>
              </div>
            </dl>
          ) : (
            <label>
              <span>Amount</span>
              <input
                type="number"
                min="1"
                step=".01"
                inputMode="decimal"
                value={amountInput}
                onChange={(event) => setAmountInput(event.target.value)}
                placeholder="0.00"
              />
            </label>
          )}
          {invalidAmount && (fixedAmount || amountInput) && (
            <div className="inline-error">
              <AlertCircle size={15} />
              Your balance must cover the amount plus the transfer fee.
            </div>
          )}
          <Button
            disabled={invalidAmount}
            onClick={() => {
              setError("")

              setStep("authorize")
            }}
          >
            Continue to {biometricEnabled ? "biometrics" : "MPIN"}
          </Button>
        </>
      ) : biometricEnabled && !usingPin ? (
        <>
          <p>Approve paying {formatPeso(amount)} with your biometric.</p>
          <Button disabled={busy} onClick={() => void payWithBiometric()}>
            {busy ? "Verifying…" : "Verify with biometrics and pay"}
          </Button>
          <button
            type="button"
            className="authorization-back"
            disabled={busy}
            onClick={() => setUsingPin(true)}
          >
            Use MPIN instead
          </button>
        </>
      ) : (
        <>
          <p>Enter your MPIN to pay {formatPeso(amount)}.</p>
          <label>
            <span>Four-digit MPIN</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={4}
              value={pin}
              onChange={(event) =>
                setPin(event.target.value.replace(/\D/g, "").slice(0, 4))
              }
            />
          </label>
          <Button
            disabled={busy || pin.length !== 4}
            onClick={() => void payWithPin()}
            icon={
              busy ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <KeyRound size={16} />
              )
            }
          >
            {busy ? "Verifying…" : "Verify MPIN and pay"}
          </Button>
        </>
      )}
      {step === "authorize" && (
        <button
          type="button"
          className="authorization-back"
          disabled={busy}
          onClick={() => {
            setStep("review")

            setPin("")

            setError("")
          }}
        >
          Back to payment details
        </button>
      )}
    </div>
  )
}
