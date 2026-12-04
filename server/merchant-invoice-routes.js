import { Router } from "express"
import { errors as joseErrors } from "jose"
import { issueInvoiceStepUp } from "./merchant-invoice-security.js"
import { payMerchantFeeInvoice } from "./merchant-invoice-store.js"

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const idempotencyKeyPattern = /^[a-zA-Z0-9._:-]{16,100}$/
const paymentConflicts = new Set([
  "The merchant account must be active to pay invoices.",
  "The merchant invoice was not found.",
  "This idempotency key was already used for a different invoice.",
  "This invoice has already been paid.",
  "This statement does not require payment.",
  "Insufficient available merchant wallet balance.",
  "The security confirmation has already been used.",
])

export function createMerchantInvoiceRouter({
  pool, jwtSecret, verifyPin, verifyBiometric, getMerchantWalletState,
  requireInteractiveSession, authorizationLimiter,
}) {
  const router = Router()
  router.use(requireInteractiveSession)
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store")
    next()
  })

  router.get("/", async (req, res) => {
    const before = req.query.before
    if (before !== undefined && (typeof before !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(before)))
      return res.status(400).json({ error: "The statement cursor is invalid." })
    const { rows } = await pool.query(
      `SELECT invoice.id, invoice.reference, invoice.billing_month AS "billingMonth",
         invoice.collections::text, invoice.refunds::text, invoice.adjustments::text,
         invoice.opening_carry::text AS "openingCarry",
         invoice.net_collections::text AS "netCollections",
         invoice.closing_carry::text AS "closingCarry", invoice.amount_due::text AS "amountDue",
         invoice.issued_at AS "issuedAt", invoice.due_at AS "dueAt", payment.paid_at AS "paidAt",
         CASE WHEN payment.invoice_id IS NOT NULL THEN 'paid'
           WHEN invoice.amount_due = 0 THEN 'no_payment_required'
           WHEN invoice.due_at < NOW() THEN 'overdue' ELSE 'unpaid' END AS status
       FROM merchant_fee_invoices invoice
       LEFT JOIN merchant_fee_invoice_payments payment ON payment.invoice_id = invoice.id
       WHERE invoice.merchant_email = $1 AND ($2::text IS NULL OR invoice.billing_month < $2)
       ORDER BY invoice.billing_month DESC LIMIT 26`,
      [req.merchantEmail, before || null],
    )
    const items = rows.slice(0, 25)
    return res.json({ items, nextBefore: rows.length > 25 ? items[items.length - 1].billingMonth : null })
  })

  router.post("/:id/authorize", authorizationLimiter, async (req, res) => {
    const idempotencyKey = req.body?.idempotencyKey
    const method = req.body?.method
    if (!uuid.test(req.params.id) || typeof idempotencyKey !== "string" ||
        !idempotencyKeyPattern.test(idempotencyKey) || !["pin", "biometric"].includes(method)) {
      return res.status(400).json({ error: "The invoice authorization details are invalid." })
    }
    const { rows } = await pool.query(
      `SELECT invoice.id, invoice.amount_due::text, payment.invoice_id AS paid
       FROM merchant_fee_invoices invoice
       JOIN merchant_accounts account ON account.email = invoice.merchant_email AND account.active = TRUE
       LEFT JOIN merchant_fee_invoice_payments payment ON payment.invoice_id = invoice.id
       WHERE invoice.id = $1 AND invoice.merchant_email = $2`,
      [req.params.id, req.merchantEmail],
    )
    const invoice = rows[0]
    if (!invoice) return res.status(404).json({ error: "The invoice was not found or the merchant is inactive." })
    if (invoice.amount_due === "0.00")
      return res.status(409).json({ error: "This statement does not require payment." })
    const verification = method === "pin"
      ? await verifyPin(req.merchantEmail, req.body?.pin)
      : await verifyBiometric(req.merchantEmail, req.body?.secret, req.body?.deviceToken)
    if (verification.status !== 200)
      return res.status(verification.status).json({ error: verification.error })
    const stepUpToken = await issueInvoiceStepUp(jwtSecret, {
      merchantEmail: req.merchantEmail,
      invoiceId: invoice.id,
      amount: invoice.amount_due,
      idempotencyKey,
    })
    return res.json({ stepUpToken })
  })

  router.post("/:id/pay", authorizationLimiter, async (req, res, next) => {
    const key = req.get("Idempotency-Key")
    const token = req.get("X-Step-Up-Token")
    if (!uuid.test(req.params.id) || typeof key !== "string" ||
        !idempotencyKeyPattern.test(key) || !token || token.length > 4096)
      return res.status(400).json({ error: "Valid invoice payment authorization is required." })
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const result = await payMerchantFeeInvoice(client, {
        merchantEmail: req.merchantEmail, invoiceId: req.params.id,
        idempotencyKey: key, stepUpToken: token, jwtSecret, getMerchantWalletState,
      })
      await client.query("COMMIT")
      return res.json(result)
    } catch (error) {
      await client.query("ROLLBACK")
      if (paymentConflicts.has(error.message))
        return res.status(error.message === "The merchant invoice was not found." ? 404 : 409)
          .json({ error: error.message })
      if (error instanceof joseErrors.JOSEError ||
          error?.message === "The security confirmation does not match this invoice payment.")
        return res.status(403).json({ error: "Verify this invoice payment again." })
      return next(error)
    } finally {
      client.release()
    }
  })
  return router
}
