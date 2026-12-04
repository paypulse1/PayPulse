import { Router } from "express"
import { randomUUID } from "node:crypto"

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function createMerchantInvoiceAdminRouter({ pool, prepareAdminApproval, consumeAdminApproval, recordAdminAuditEvent }) {
  const router = Router()
  router.use((req, res, next) => {
    if (!["super_admin", "finance", "auditor"].includes(req.adminRole))
      return res.status(403).json({ error: "This role cannot view merchant fee statements." })
    res.set("Cache-Control", "no-store")
    next()
  })
  router.get("/", async (req, res) => {
    const before = req.query.before
    if (before !== undefined && (typeof before !== "string" || !uuid.test(before)))
      return res.status(400).json({ error: "The statement cursor is invalid." })
    const { rows } = await pool.query(
      `SELECT invoice.id, invoice.reference, invoice.merchant_email AS "merchantEmail",
         invoice.billing_month AS "billingMonth", invoice.amount_due::text AS "amountDue",
         invoice.issued_at AS "issuedAt", invoice.due_at AS "dueAt", payment.paid_at AS "paidAt",
         CASE WHEN payment.invoice_id IS NOT NULL THEN 'paid'
           WHEN invoice.amount_due = 0 THEN 'no_payment_required'
           WHEN invoice.due_at < NOW() THEN 'overdue' ELSE 'unpaid' END AS status,
         CASE WHEN notice.invoice_id IS NULL THEN 'missing'
           WHEN notice.manual_review_at IS NOT NULL THEN 'manual_review'
           WHEN notice.sent_at IS NOT NULL THEN 'sent' ELSE 'queued' END AS "emailStatus",
         notice.last_error AS "emailError",
         CASE WHEN overdue.manual_review_at IS NOT NULL THEN 'manual_review'
           WHEN overdue.sent_at IS NOT NULL THEN 'sent'
           WHEN overdue.cancelled_at IS NOT NULL THEN 'cancelled'
           WHEN overdue.invoice_id IS NOT NULL THEN 'queued' ELSE NULL END AS "overdueEmailStatus",
         overdue.last_error AS "overdueEmailError"
       FROM merchant_fee_invoices invoice
       LEFT JOIN merchant_fee_invoice_payments payment ON payment.invoice_id = invoice.id
       LEFT JOIN merchant_fee_invoice_email_outbox notice ON notice.invoice_id = invoice.id
       LEFT JOIN merchant_fee_invoice_overdue_email_outbox overdue ON overdue.invoice_id = invoice.id
       WHERE $1::uuid IS NULL OR (invoice.issued_at, invoice.id) <
         (SELECT issued_at, id FROM merchant_fee_invoices WHERE id = $1::uuid)
       ORDER BY invoice.issued_at DESC, invoice.id DESC LIMIT 51`,
      [before || null],
    )
    const items = rows.slice(0, 50)
    return res.json({ items, nextBefore: rows.length > 50 ? items[items.length - 1].id : null })
  })
  router.post("/:id/emails/:kind/resolve", async (req, res, next) => {
    if (!["super_admin", "finance"].includes(req.adminRole))
      return res.status(403).json({ error: "This role cannot resolve email delivery reviews." })
    const { id, kind } = req.params
    const { decision } = req.body || {}
    const evidence = typeof req.body?.evidence === "string" ? req.body.evidence.trim() : ""
    if (!uuid.test(id) || !["initial", "overdue"].includes(kind) ||
        !["accepted", "retry"].includes(decision) || evidence.length < 10 || evidence.length > 500)
      return res.status(400).json({ error: "A valid delivery decision and 10–500 characters of evidence are required." })
    const table = kind === "initial" ? "merchant_fee_invoice_email_outbox" : "merchant_fee_invoice_overdue_email_outbox"
    const current = await pool.query(
      `SELECT delivery_generation FROM ${table}
       WHERE invoice_id = $1 AND manual_review_at IS NOT NULL AND sent_at IS NULL`,
      [id],
    )
    if (!current.rowCount)
      return res.status(409).json({ error: "This email no longer requires manual review." })
    const payload = { kind, decision, evidence, generation: current.rows[0].delivery_generation }
    const actionKey = "merchant_invoice_email_review"
    const targetKey = `${id}:${kind}`
    const approval = await prepareAdminApproval({ req, res, actionKey, targetKey, payload })
    if (approval.response || approval.error) return approval.response || approval.error

    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const selected = await client.query(
        `SELECT * FROM ${table} WHERE invoice_id = $1 FOR UPDATE`, [id],
      )
      const row = selected.rows[0]
      if (!row || !row.manual_review_at || row.sent_at || row.delivery_generation !== payload.generation ||
          (kind === "overdue" && row.cancelled_at)) {
        await client.query("ROLLBACK")
        return res.status(409).json({ error: "This email review has changed. Refresh and investigate again." })
      }
      if (decision === "retry" && kind === "overdue") {
        const payment = await client.query(
          "SELECT 1 FROM merchant_fee_invoice_payments WHERE invoice_id = $1", [id],
        )
        if (payment.rowCount) {
          await client.query("ROLLBACK")
          return res.status(409).json({ error: "A paid invoice cannot receive a new overdue notice." })
        }
      }
      const consumed = await consumeAdminApproval(client, {
        requestId: approval.requestId, actionKey, targetKey, payload, actor: req.adminEmail,
      })
      if (!consumed) {
        await client.query("ROLLBACK")
        return res.status(409).json({ error: "The approved action has already been used or is no longer valid." })
      }
      await client.query(
        `INSERT INTO merchant_fee_invoice_email_reviews
          (id, invoice_id, kind, decision, evidence, actor, approval_request_id,
           delivery_generation, delivery_payload, first_attempt_at, last_error)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [randomUUID(), id, kind, decision, evidence, req.adminEmail, approval.requestId,
          row.delivery_generation, row.delivery_payload, row.first_attempt_at, row.last_error],
      )
      if (decision === "accepted") {
        await client.query(
          `UPDATE ${table} SET sent_at = NOW(), manual_review_at = NULL, last_error = NULL,
           claimed_by = NULL, claimed_until = NULL WHERE invoice_id = $1`, [id],
        )
      } else {
        await client.query(
          `UPDATE ${table} SET delivery_generation = delivery_generation + 1,
           delivery_payload = NULL, first_attempt_at = NULL, manual_review_at = NULL,
           last_error = NULL, next_attempt_at = NOW(), claimed_by = NULL, claimed_until = NULL
           WHERE invoice_id = $1`, [id],
        )
      }
      await recordAdminAuditEvent(client, {
        eventKey: `merchant-invoice-email-review:${approval.requestId}`,
        category: "Merchant invoice email",
        action: decision === "accepted" ? "Provider acceptance verified" : "Delivery retry authorized",
        target: id, actor: req.adminEmail, summary: `${kind}: ${evidence}`,
      })
      await client.query("COMMIT")
      return res.json({ id, kind, status: decision === "accepted" ? "sent" : "queued" })
    } catch (error) {
      await client.query("ROLLBACK")
      return next(error)
    } finally {
      client.release()
    }
  })
  return router
}
