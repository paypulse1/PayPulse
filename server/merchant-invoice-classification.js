import { initializeMerchantFeeBilling, recordMerchantFeeEvent } from "./merchant-invoice-store.js"

// The caller must lock the payment and keep classification and ledger posting
// in the same transaction. Existing successful payments are never reclassified.
export async function classifyCollectionForInvoice(client, {
  paymentId, merchantEmail, amount, firstSuccessfulTransition, occurredAt,
}) {
  const existing = await client.query(
    `SELECT merchant_email, fee_model, occurred_at
     FROM merchant_fee_collection_classifications WHERE payment_id = $1`,
    [paymentId],
  )
  let classification = existing.rows[0]
  if (!classification) {
    const result = await client.query(
      `INSERT INTO merchant_fee_collection_classifications
         (payment_id, merchant_email, fee_model, occurred_at)
       SELECT $1, $2,
         CASE WHEN $3::boolean AND cutover.starts_at IS NOT NULL AND $4::timestamptz >= cutover.starts_at
             AND NOT EXISTS (SELECT 1 FROM platform_fee_ledger
               WHERE source_type = 'COLLECTION' AND source_id = $1)
             AND NOT EXISTS (SELECT 1 FROM merchant_wallet_ledger
               WHERE source_type = 'COLLECTION' AND source_id = $1)
           THEN 'INVOICE' ELSE 'LEGACY' END,
         $4::timestamptz
       FROM (SELECT (SELECT starts_at FROM merchant_fee_cutover WHERE singleton) AS starts_at) cutover
       RETURNING merchant_email, fee_model, occurred_at`,
      [paymentId, merchantEmail, firstSuccessfulTransition === true, occurredAt],
    )
    classification = result.rows[0]
  }
  if (!classification || classification.merchant_email !== merchantEmail)
    throw new Error("The collection fee classification does not match the merchant.")
  if (classification.fee_model === "INVOICE") {
    const start = await client.query(
      `SELECT COALESCE(state.first_month, TO_CHAR(GREATEST(cutover.starts_at, account.created_at)
         AT TIME ZONE 'Asia/Manila', 'YYYY-MM')) AS first_month
       FROM merchant_fee_cutover cutover CROSS JOIN merchant_accounts account
       LEFT JOIN merchant_fee_billing_state state ON state.merchant_email = account.email
       WHERE cutover.singleton AND account.email = $1`,
      [merchantEmail],
    )
    if (!start.rowCount) throw new Error("The merchant invoice cutover is unavailable.")
    await initializeMerchantFeeBilling(client, merchantEmail, start.rows[0].first_month)
    await recordMerchantFeeEvent(client, {
      merchantEmail, sourceType: "COLLECTION", sourceId: paymentId,
      amount, occurredAt: classification.occurred_at,
    })
  }
  return classification.fee_model
}

export async function recordInvoiceRefundTransition(client, {
  merchantEmail, paymentId, disbursementId, amount, reversed, occurredAt,
}) {
  const { rows } = await client.query(
    `SELECT classification.fee_model,
       COALESCE((SELECT occurred_at FROM merchant_fee_events
         WHERE source_type = $2 AND source_id = $3), $5::timestamptz) AS occurred_at
     FROM merchant_fee_collection_classifications classification
     WHERE classification.payment_id = $1 AND classification.merchant_email = $4`,
    [paymentId, reversed ? "REFUND_REVERSAL" : "REFUND", disbursementId, merchantEmail, occurredAt],
  )
  if (!rows.length || rows[0].fee_model === "LEGACY") return false
  if (!rows[0].occurred_at) throw new Error("The refund outcome observation timestamp is missing.")
  await recordMerchantFeeEvent(client, {
    merchantEmail, sourceType: reversed ? "REFUND_REVERSAL" : "REFUND",
    sourceId: disbursementId, collectionSourceId: paymentId,
    ...(reversed ? { refundSourceId: disbursementId } : {}),
    amount, occurredAt: rows[0].occurred_at,
  })
  return true
}
