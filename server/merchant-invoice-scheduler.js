import { issueMerchantFeeInvoice } from "./merchant-invoice-store.js"

export async function enrollMerchantFeeBilling(pool, { limit = 50 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 500)
    throw new Error("The invoice enrollment batch size is invalid.")
  let enrolled = 0
  for (let index = 0; index < limit; index += 1) {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const { rows } = await client.query(
        `SELECT account.email,
           TO_CHAR(GREATEST(cutover.starts_at, account.created_at)
             AT TIME ZONE 'Asia/Manila', 'YYYY-MM') AS first_month
         FROM merchant_accounts account
         CROSS JOIN merchant_fee_cutover cutover
         WHERE cutover.singleton AND account.active = TRUE
           AND NOT EXISTS (SELECT 1 FROM merchant_fee_billing_state state
             WHERE state.merchant_email = account.email)
         ORDER BY account.created_at, account.email
         LIMIT 1 FOR UPDATE OF account SKIP LOCKED`,
      )
      if (!rows.length) {
        await client.query("COMMIT")
        return { enrolled }
      }
      await client.query(
        `INSERT INTO merchant_fee_billing_state (merchant_email, first_month)
         VALUES ($1, $2) ON CONFLICT (merchant_email) DO NOTHING`,
        [rows[0].email, rows[0].first_month],
      )
      await client.query("COMMIT")
      enrolled += 1
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  }
  return { enrolled }
}

export async function issueDueMerchantFeeInvoices(pool, { limit = 50 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 500)
    throw new Error("The invoice issuance batch size is invalid.")
  let issued = 0
  for (let index = 0; index < limit; index += 1) {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const { rows } = await client.query(
        `SELECT account.email AS merchant_email,
           CASE WHEN state.last_month IS NULL THEN state.first_month
             ELSE TO_CHAR(TO_DATE(state.last_month, 'YYYY-MM') + INTERVAL '1 month', 'YYYY-MM')
           END AS billing_month
         FROM merchant_accounts account
         JOIN merchant_fee_billing_state state ON state.merchant_email = account.email
         WHERE (CASE WHEN state.last_month IS NULL THEN state.first_month
             ELSE TO_CHAR(TO_DATE(state.last_month, 'YYYY-MM') + INTERVAL '1 month', 'YYYY-MM')
           END) < TO_CHAR(NOW() AT TIME ZONE 'Asia/Manila', 'YYYY-MM')
         ORDER BY billing_month, account.email
         LIMIT 1 FOR UPDATE OF account SKIP LOCKED`,
      )
      if (!rows.length) {
        await client.query("COMMIT")
        return { issued }
      }

      const result = await issueMerchantFeeInvoice(
        client, rows[0].merchant_email, rows[0].billing_month,
      )
      await client.query("COMMIT")
      if (result.created) issued += 1
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  }
  return { issued }
}

export async function queueOverdueMerchantFeeNotices(pool, { limit = 50 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 500)
    throw new Error("The overdue notification batch size is invalid.")
  const result = await pool.query(
    `INSERT INTO merchant_fee_invoice_overdue_email_outbox (invoice_id)
     SELECT invoice.id FROM merchant_fee_invoices invoice
     WHERE invoice.amount_due > 0 AND invoice.due_at < NOW()
       AND NOT EXISTS (SELECT 1 FROM merchant_fee_invoice_payments payment WHERE payment.invoice_id = invoice.id)
       AND NOT EXISTS (SELECT 1 FROM merchant_fee_invoice_overdue_email_outbox outbox WHERE outbox.invoice_id = invoice.id)
     ORDER BY invoice.due_at, invoice.id LIMIT $1
     ON CONFLICT (invoice_id) DO NOTHING RETURNING invoice_id`,
    [limit],
  )
  return { queued: result.rowCount }
}
