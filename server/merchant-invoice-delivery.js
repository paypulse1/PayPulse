import { randomUUID } from "node:crypto"
import { createMerchantInvoiceEmail } from "./merchant-invoice-email.js"

const manilaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
})

export async function dispatchMerchantInvoiceEmails({
  pool, from, apiKey, portalUrl, fetchImpl = fetch, logger = console, kind = "initial",
}) {
  if (!from || !apiKey || !portalUrl)
    throw new Error("Merchant invoice email delivery is not configured.")
  if (!["initial", "overdue"].includes(kind))
    throw new Error("The invoice email delivery type is invalid.")
  const table = kind === "overdue"
    ? "merchant_fee_invoice_overdue_email_outbox" : "merchant_fee_invoice_email_outbox"
  const claimId = randomUUID()
  const claimed = await pool.query(
    `WITH candidates AS (
       SELECT invoice_id FROM ${table}
       WHERE sent_at IS NULL AND manual_review_at IS NULL AND next_attempt_at <= NOW()
         ${kind === "overdue" ? "AND cancelled_at IS NULL" : ""}
         AND (claimed_until IS NULL OR claimed_until < NOW())
       ORDER BY next_attempt_at, invoice_id
       LIMIT 25 FOR UPDATE SKIP LOCKED
     )
     UPDATE ${table} outbox
     SET claimed_by = $1, claimed_until = NOW() + INTERVAL '5 minutes'
     FROM candidates WHERE outbox.invoice_id = candidates.invoice_id
     RETURNING outbox.invoice_id`,
    [claimId],
  )
  for (const { invoice_id: invoiceId } of claimed.rows) {
    try {
      const { rows } = await pool.query(
        `SELECT invoice.*, account.contact_person, account.business_name,
           EXISTS (SELECT 1 FROM merchant_fee_invoice_payments payment WHERE payment.invoice_id = invoice.id) AS paid
         FROM merchant_fee_invoices invoice
         JOIN merchant_accounts account ON account.email = invoice.merchant_email
         WHERE invoice.id = $1`,
        [invoiceId],
      )
      const invoice = rows[0]
      if (!invoice) throw new Error("The queued invoice or merchant is missing.")
      if (kind === "overdue" && invoice.paid) {
        await pool.query(
          `UPDATE ${table} SET cancelled_at = NOW(), claimed_by = NULL, claimed_until = NULL
           WHERE invoice_id = $1 AND claimed_by = $2 AND sent_at IS NULL`,
          [invoiceId, claimId],
        )
        continue
      }
      const email = createMerchantInvoiceEmail({
        contactPerson: invoice.contact_person || invoice.business_name || invoice.merchant_email,
        invoiceReference: invoice.reference,
        billingMonth: invoice.billing_month,
        issuedDate: manilaDate.format(new Date(invoice.issued_at)),
        dueDate: manilaDate.format(new Date(invoice.due_at)),
        collections: invoice.collections,
        refunds: invoice.refunds,
        adjustments: invoice.adjustments,
        carryForward: invoice.opening_carry,
        amountDue: invoice.amount_due,
        portalUrl,
        overdue: kind === "overdue",
      })
      const prepared = await pool.query(
        `UPDATE ${table}
         SET delivery_payload = COALESCE(delivery_payload, $3::jsonb),
             first_attempt_at = COALESCE(first_attempt_at, NOW())
         WHERE invoice_id = $1 AND claimed_by = $2 AND sent_at IS NULL
           AND claimed_until > NOW() AND manual_review_at IS NULL
         RETURNING delivery_payload, delivery_generation,
           first_attempt_at < NOW() - INTERVAL '23 hours' AS expired`,
        [invoiceId, claimId, JSON.stringify({ from, to: [invoice.merchant_email], ...email })],
      )
      if (!prepared.rowCount) throw new Error("The invoice email delivery claim was lost.")
      if (prepared.rows[0].expired ||
          prepared.rows[0].delivery_payload.to?.[0] !== invoice.merchant_email) {
        await pool.query(
          `UPDATE ${table}
           SET manual_review_at = NOW(), claimed_by = NULL, claimed_until = NULL,
               last_error = $3
           WHERE invoice_id = $1 AND claimed_by = $2 AND sent_at IS NULL`,
          [invoiceId, claimId, prepared.rows[0].expired
            ? "Automatic retry stopped before the provider idempotency window expires."
            : "Merchant email changed after the first delivery attempt."],
        )
        logger.error("Merchant invoice email requires manual review", { invoiceId })
        continue
      }
      const response = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `merchant-invoice/${kind === "overdue" ? "overdue/" : ""}${invoice.id}${prepared.rows[0].delivery_generation ? `/retry/${prepared.rows[0].delivery_generation}` : ""}`,
        },
        body: JSON.stringify(prepared.rows[0].delivery_payload),
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) throw new Error(`Resend returned HTTP ${response.status}.`)
      const updated = await pool.query(
        `UPDATE ${table}
         SET sent_at = NOW(), claimed_by = NULL, claimed_until = NULL, last_error = NULL
         WHERE invoice_id = $1 AND claimed_by = $2 AND sent_at IS NULL`,
        [invoiceId, claimId],
      )
      if (!updated.rowCount) throw new Error("The invoice email delivery claim was lost.")
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.error("Merchant invoice email remains queued", { invoiceId, error: message })
      await pool.query(
        `UPDATE ${table}
         SET attempts = attempts + 1,
             next_attempt_at = NOW() + LEAST(INTERVAL '1 hour', INTERVAL '1 minute' * POWER(2, LEAST(attempts, 6))),
             claimed_by = NULL, claimed_until = NULL, last_error = $3
         WHERE invoice_id = $1 AND claimed_by = $2 AND sent_at IS NULL`,
        [invoiceId, claimId, message.slice(0, 500)],
      )
    }
  }
  return { claimed: claimed.rowCount }
}
