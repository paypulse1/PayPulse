import { parseMinorUnits } from "./money.js"

function providerTimestamp(value, field) {
  const match = typeof value === "string" &&
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.exec(value)
  if (!match)
    throw new Error(`SwiftPay did not provide a valid ${field} timestamp.`)
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match
  const year = Number(yearText), month = Number(monthText), day = Number(dayText)
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > days[month - 1] ||
      Number(hourText) > 23 || Number(minuteText) > 59 || Number(secondText) > 59)
    throw new Error(`SwiftPay returned an invalid ${field} timestamp.`)
  const timestamp = new Date(value)
  if (!Number.isFinite(timestamp.getTime()) || timestamp.getTime() > Date.now() + 300_000)
    throw new Error(`SwiftPay returned an invalid ${field} timestamp.`)
  return timestamp.toISOString()
}

export async function observeInvoicePaymentSuccess(db, paymentRequest, id) {
  const result = await db.query(
    `SELECT merchant_email, reference_no, payment_token, status, amount, currency, fee_success_occurred_at
     FROM payment_links WHERE id = $1`, [id],
  )
  const row = result.rows[0]
  if (!row?.merchant_email || row.fee_success_occurred_at ||
      !["CREATING", "ACTIVE", "PENDING", "OUTCOME_UNKNOWN", "SETTLEMENT_RETRY"].includes(row.status))
    return
  const legacyObservation = await db.query(
    `UPDATE payment_links
     SET fee_success_observed_at = COALESCE(fee_success_observed_at, clock_timestamp()),
         fee_success_occurred_at = COALESCE(fee_success_occurred_at, clock_timestamp())
     WHERE id = $1 AND status IN ('CREATING', 'ACTIVE', 'PENDING', 'OUTCOME_UNKNOWN', 'SETTLEMENT_RETRY')
       AND NOT EXISTS (SELECT 1 FROM merchant_fee_cutover
         WHERE singleton AND starts_at <= clock_timestamp())
     RETURNING id`,
    [id],
  )
  if (legacyObservation.rowCount) return
  if (!row.payment_token) throw new Error("The confirmed payment has no SwiftPay payment token.")
  const { data } = await paymentRequest("/payments", row.payment_token)
  if (data?.paymentStatus !== "EXECUTED" || data.id !== row.payment_token ||
      data.referenceNo !== row.reference_no || data.currency !== row.currency ||
      parseMinorUnits(data.amount) !== parseMinorUnits(row.amount))
    throw new Error("SwiftPay payment details do not match the confirmed collection.")
  const occurredAt = providerTimestamp(data.executedOn, "payment execution")
  await db.query(
    `UPDATE payment_links
     SET fee_success_observed_at = COALESCE(fee_success_observed_at, clock_timestamp()),
         fee_success_occurred_at = COALESCE(fee_success_occurred_at, $2::timestamptz)
     WHERE id = $1 AND status IN ('CREATING', 'ACTIVE', 'PENDING', 'OUTCOME_UNKNOWN', 'SETTLEMENT_RETRY')`,
    [id, occurredAt],
  )
}

export async function observeInvoiceDisbursement(db, providerRequest, id, providerId, status) {
  const successful = ["EXECUTED", "SUCCESS", "COMPLETED"].includes(status)
  if (!successful && status !== "REVERSED") return
  const { rows } = await db.query(
    `SELECT transfer.swiftpay_id, transfer.merchant_reference_no, transfer.status, transfer.amount,
       transfer.fee_refund_observed_at, transfer.fee_refund_occurred_at,
       classification.fee_model
     FROM disbursements transfer
     LEFT JOIN merchant_fee_collection_classifications classification
       ON classification.payment_id = transfer.refund_payment_id
         AND classification.merchant_email = transfer.merchant_email
     WHERE transfer.id = $1 AND transfer.refund_payment_id IS NOT NULL`, [id],
  )
  const row = rows[0]
  if (!row || row.fee_model !== "INVOICE") return
  if (!successful) {
    await db.query(
      `UPDATE disbursements SET fee_refund_reversal_observed_at =
        COALESCE(fee_refund_reversal_observed_at, clock_timestamp())
       WHERE id = $1 AND UPPER(status) IN ('EXECUTED', 'SUCCESS', 'COMPLETED', 'REVERSED')`,
      [id],
    )
    return
  }
  if (row.fee_refund_occurred_at) return
  const remoteId = providerId || row.swiftpay_id
  if (!remoteId) throw new Error("The confirmed refund has no SwiftPay disbursement ID.")
  const { data } = await providerRequest(`/disbursements/${encodeURIComponent(remoteId)}`)
  if (data?.id !== remoteId || data.merchantReferenceNo !== row.merchant_reference_no ||
      data.status !== "EXECUTED" ||
      parseMinorUnits(data.creditInformation?.amount) !== parseMinorUnits(row.amount))
    throw new Error("SwiftPay disbursement details do not match the confirmed refund.")
  const occurredAt = providerTimestamp(data.settlementTime, "disbursement settlement")
  await db.query(
    `UPDATE disbursements SET
       fee_refund_observed_at = COALESCE(fee_refund_observed_at, clock_timestamp()),
       fee_refund_occurred_at = COALESCE(fee_refund_occurred_at, $2::timestamptz)
     WHERE id = $1 AND (UPPER(status) = $3 OR UPPER(status) NOT IN
       ('EXECUTED', 'SUCCESS', 'COMPLETED', 'REJECTED', 'ERROR', 'FAILED',
        'CANCELED', 'CANCELLED', 'EXPIRED', 'REVERSED'))`,
    [id, occurredAt, status],
  )
}
