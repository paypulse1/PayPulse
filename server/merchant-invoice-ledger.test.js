import { randomUUID } from "node:crypto"
import pg from "pg"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createLedgerService } from "./ledger.js"
import { createPaymentStateService } from "./payment-state.js"
import { initializeMerchantFeeBilling, issueMerchantFeeInvoice, merchantInvoiceSchema, payMerchantFeeInvoice } from "./merchant-invoice-store.js"
import { merchantFeeCutoverSchema } from "./merchant-invoice-cutover.js"
import { merchantInvoiceRolloutGuardSchema } from "./merchant-invoice-rollout-guard.js"
import { classifyCollectionForInvoice, recordInvoiceRefundTransition } from "./merchant-invoice-classification.js"
import { observeInvoiceDisbursement, observeInvoicePaymentSuccess } from "./merchant-invoice-provider-time.js"
import { issueInvoiceStepUp } from "./merchant-invoice-security.js"

const databaseUrl = process.env.TEST_DATABASE_URL
const integration = databaseUrl ? describe : describe.skip

integration("invoice collection settlement against PostgreSQL", () => {
  let pool, scopedPool, schema, ledger, state, observeRefund
  const merchant = "merchant@example.test"
  const referrer = "referrer@example.test"
  async function query(sql, params = []) {
    const client = await scopedPool.connect()
    try { return await client.query(sql, params) } finally { client.release() }
  }
  beforeAll(async () => {
    const url = new URL(databaseUrl)
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.pathname !== "/paypulse_test")
      throw new Error("Invoice integration tests require the local paypulse_test database.")
    pool = new pg.Pool({ connectionString: databaseUrl })
    schema = `ledger_invoice_test_${randomUUID().replaceAll("-", "")}`
    await pool.query(`CREATE SCHEMA ${schema}`)
    scopedPool = {
      connect: async () => {
        const client = await pool.connect()
        await client.query(`SET search_path TO ${schema}`)
        return client
      },
    }
    await query(`
      CREATE TABLE merchant_accounts (
        email TEXT PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT '2025-01-01',
        active BOOLEAN NOT NULL DEFAULT TRUE, referred_by_email TEXT,
        downline_commission_rate NUMERIC(5,2) NOT NULL DEFAULT 0
      );
      CREATE TABLE payment_links (
        id UUID PRIMARY KEY, merchant_email TEXT, reference_no TEXT NOT NULL, amount NUMERIC(18,2) NOT NULL,
        status TEXT NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW(), fee_success_observed_at TIMESTAMPTZ,
        fee_success_occurred_at TIMESTAMPTZ, payment_token TEXT,
        currency TEXT NOT NULL DEFAULT 'PHP',
        collection_amount_krw NUMERIC
      );
      CREATE TABLE disbursements (
        id UUID PRIMARY KEY, status TEXT NOT NULL, merchant_email TEXT NOT NULL,
        swiftpay_id TEXT, error_message TEXT, updated_at TIMESTAMPTZ DEFAULT NOW(),
        refund_payment_id UUID, amount NUMERIC(18,2) NOT NULL, transfer_fee NUMERIC(18,2) NOT NULL DEFAULT 0,
        merchant_reference_no TEXT NOT NULL, refund_ledger_reversed_at TIMESTAMPTZ,
        fee_refund_observed_at TIMESTAMPTZ, fee_refund_occurred_at TIMESTAMPTZ,
        fee_refund_reversal_observed_at TIMESTAMPTZ
      );
      CREATE TABLE system_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT);
      CREATE TABLE merchant_wallet_ledger (
        id UUID PRIMARY KEY, merchant_email TEXT NOT NULL, source_type TEXT NOT NULL,
        source_id UUID NOT NULL, amount NUMERIC(18,2) NOT NULL, reference_no TEXT NOT NULL,
        UNIQUE (source_type, source_id)
      );
      CREATE TABLE merchant_wallet_adjustments (merchant_email TEXT, amount NUMERIC(18,2));
      CREATE TABLE platform_fee_ledger (
        id UUID PRIMARY KEY, source_type TEXT NOT NULL, source_id UUID NOT NULL,
        merchant_email TEXT NOT NULL, amount NUMERIC(18,2) NOT NULL, UNIQUE (source_type, source_id)
      );
      CREATE TABLE downline_commissions (
        id UUID PRIMARY KEY, payment_id UUID UNIQUE, referrer_email TEXT, downline_email TEXT,
        rate NUMERIC, amount NUMERIC(18,2), reversed_at TIMESTAMPTZ
      );
      CREATE TABLE accounting_journal_entries (
        id UUID PRIMARY KEY, source_type TEXT NOT NULL, source_id UUID NOT NULL,
        reference TEXT NOT NULL, currency TEXT NOT NULL, UNIQUE(source_type, source_id)
      );
      CREATE TABLE accounting_journal_lines (
        id UUID PRIMARY KEY, entry_id UUID REFERENCES accounting_journal_entries(id),
        line_number INTEGER, account_code TEXT, side TEXT, amount NUMERIC(18,2)
      );
      CREATE TABLE used_step_up_tokens (jti TEXT PRIMARY KEY, merchant_email TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL);
      INSERT INTO merchant_accounts (email) VALUES ('referrer@example.test');
      INSERT INTO merchant_accounts (email, referred_by_email, downline_commission_rate)
        VALUES ('merchant@example.test', 'referrer@example.test', 10);
      INSERT INTO system_settings VALUES ('collection_fee_percent', '0.5'), ('agreement_activation_fee', '5000');
    `)
    await query(merchantInvoiceSchema)
    await query(merchantFeeCutoverSchema)
    await query(merchantInvoiceRolloutGuardSchema)
    await query(`INSERT INTO merchant_fee_cutover (starts_at, scheduled_at, scheduled_by)
      VALUES ('2025-02-01 00:00:00 Asia/Manila', '2025-01-01 00:00:00 Asia/Manila', 'test')`)
    const noop = async () => {}
    observeRefund = (id, providerId, status) => observeInvoiceDisbursement(
      { query },
      async () => {
        const { rows } = await query("SELECT merchant_reference_no, amount FROM disbursements WHERE id = $1", [id])
        return { data: { id: providerId, status: "EXECUTED", merchantReferenceNo: rows[0].merchant_reference_no,
          creditInformation: { amount: rows[0].amount }, settlementTime: new Date().toISOString() } }
      }, id, providerId, status,
    )
    ledger = createLedgerService({
      pool: scopedPool, queueSuccessfulTransaction: noop, queueTransactionWebhook: noop,
      classifyCollectionForInvoice, recordInvoiceRefundTransition,
      observeInvoiceRefundTransition: observeRefund,
    })
    state = createPaymentStateService({
      pool: scopedPool, settleSuccessfulCollection: ledger.settleSuccessfulCollection,
      queueSuccessfulTransaction: noop, queueTransactionWebhook: noop,
      observePaymentSuccess: (id) => query(
        `UPDATE payment_links SET fee_success_observed_at = COALESCE(fee_success_observed_at, NOW()),
           fee_success_occurred_at = COALESCE(fee_success_occurred_at, NOW())
         WHERE id = $1 AND status IN ('PENDING', 'SETTLEMENT_RETRY')`, [id],
      ),
    })
  })
  afterAll(async () => { if (pool) await pool.end() })

  it("settles post-cutover collections with unchanged referral economics and reverses refunds", async () => {
    const id = randomUUID()
    const refundId = randomUUID()
    await query(`INSERT INTO payment_links (id, merchant_email, reference_no, amount, status)
      VALUES ($1, $2, 'TEST-INVOICE-COLLECTION', 1000, 'PENDING')`, [id, merchant])
    await state.updatePaymentLinkStatus(id, "EXECUTED")
    await state.updatePaymentLinkStatus(id, "EXECUTED")
    const fee = await query("SELECT amount::text FROM platform_fee_ledger WHERE source_type = 'COLLECTION' AND source_id = $1", [id])
    expect(fee.rows[0].amount).toBe("0.00")
    const wallets = await query("SELECT merchant_email, amount::text FROM merchant_wallet_ledger WHERE source_id = $1 ORDER BY merchant_email", [id])
    expect(wallets.rows).toEqual([
      { merchant_email: merchant, amount: "900.50" },
      { merchant_email: referrer, amount: "99.50" },
    ])
    await query(`INSERT INTO disbursements (id, status, merchant_email, refund_payment_id, amount, merchant_reference_no)
      VALUES ($1, 'PENDING', $2, $3, 1000, 'TEST-REFUND')`, [refundId, merchant, id])
    await ledger.updateDisbursementStatus(refundId, "provider-id", "SUCCESS", null)
    await ledger.updateDisbursementStatus(refundId, "provider-id", "SUCCESS", null)
    await ledger.updateDisbursementStatus(refundId, "provider-id", "REVERSED", null)
    await ledger.updateDisbursementStatus(refundId, "provider-id", "REVERSED", null)
    const events = await query("SELECT source_type, amount::text FROM merchant_fee_events ORDER BY source_type")
    expect(events.rows).toEqual([
      { source_type: "COLLECTION", amount: "1000.00" },
      { source_type: "REFUND", amount: "1000.00" },
      { source_type: "REFUND_REVERSAL", amount: "1000.00" },
    ])
    const imbalance = await query(`SELECT entry.id FROM accounting_journal_entries entry
      JOIN accounting_journal_lines line ON line.entry_id = entry.id
      GROUP BY entry.id HAVING SUM(CASE WHEN line.side = 'debit' THEN line.amount ELSE -line.amount END) <> 0`)
    expect(imbalance.rows).toEqual([])
  })

  it("keeps a pre-cutover payment on the legacy fee despite later observation", async () => {
    const id = randomUUID()
    await query(`INSERT INTO payment_links (id, merchant_email, reference_no, amount, status, fee_success_observed_at, fee_success_occurred_at)
      VALUES ($1, $2, 'TEST-LEGACY-COLLECTION', 1000, 'SETTLEMENT_RETRY', NOW(), '2025-01-30T00:00:00Z')`, [id, merchant])
    await state.updatePaymentLinkStatus(id, "EXECUTED")
    const fee = await query("SELECT amount::text FROM platform_fee_ledger WHERE source_type = 'COLLECTION' AND source_id = $1", [id])
    expect(fee.rows[0].amount).toBe("5.00")
    const events = await query("SELECT id FROM merchant_fee_events WHERE source_id = $1", [id])
    expect(events.rows).toEqual([])
  })

  it("uses the provider occurrence month for a late-confirmed collection adjustment", async () => {
    const email = `${randomUUID()}@example.test`
    const id = randomUUID()
    await query("INSERT INTO merchant_accounts (email) VALUES ($1)", [email])
    const client = await scopedPool.connect()
    try {
      await client.query("BEGIN")
      await initializeMerchantFeeBilling(client, email, "2025-02")
      const february = await issueMerchantFeeInvoice(client, email, "2025-02")
      expect(february.invoice.amount_due).toBe("0.00")
      await client.query("COMMIT")
    } finally { client.release() }
    await query(`INSERT INTO payment_links (id, merchant_email, reference_no, amount, status, payment_token)
      VALUES ($1, $2, 'TEST-LATE-PROVIDER-TIME', 1000, 'PENDING', 'test-token')`, [id, email])
    const providerState = createPaymentStateService({
      pool: scopedPool, settleSuccessfulCollection: ledger.settleSuccessfulCollection,
      queueSuccessfulTransaction: async () => {}, queueTransactionWebhook: async () => {},
      observePaymentSuccess: (paymentId) => observeInvoicePaymentSuccess(
        { query }, async (path, token) => {
          expect(path).toBe("/payments")
          expect(token).toBe("test-token")
          return { data: { id: "test-token", paymentStatus: "EXECUTED", referenceNo: "TEST-LATE-PROVIDER-TIME", amount: 1000, currency: "PHP",
            executedOn: "2025-02-05T05:30:00+08:00" } }
        }, paymentId,
      ),
    })
    await providerState.updatePaymentLinkStatus(id, "EXECUTED")
    const event = await query("SELECT billing_month, occurred_at FROM merchant_fee_events WHERE source_id = $1", [id])
    expect(event.rows[0].billing_month).toBe("2025-02")
    expect(event.rows[0].occurred_at.toISOString()).toBe("2025-02-04T21:30:00.000Z")
    const next = await scopedPool.connect()
    try {
      await next.query("BEGIN")
      const march = await issueMerchantFeeInvoice(next, email, "2025-03")
      expect(march.invoice.adjustments).toBe("1000.00")
      expect(march.invoice.amount_due).toBe("5.00")
      await next.query("COMMIT")
    } finally { next.release() }
    const refundId = randomUUID()
    await query(`INSERT INTO disbursements (id, status, merchant_email, refund_payment_id, amount, merchant_reference_no)
      VALUES ($1, 'PENDING', $2, $3, 1000, 'TEST-LATE-PROVIDER-REFUND')`, [refundId, email, id])
    const refundLedger = createLedgerService({
      pool: scopedPool, queueSuccessfulTransaction: async () => {}, queueTransactionWebhook: async () => {},
      recordInvoiceRefundTransition,
      observeInvoiceRefundTransition: (transferId, providerId, status) => observeInvoiceDisbursement(
        { query }, async () => ({ data: { id: providerId, status: "EXECUTED",
          merchantReferenceNo: "TEST-LATE-PROVIDER-REFUND", creditInformation: { amount: 1000 },
          settlementTime: "2025-03-05T00:00:00+08:00" } }),
        transferId, providerId, status,
      ),
    })
    await refundLedger.updateDisbursementStatus(refundId, "provider-refund-id", "EXECUTED", null)
    const refund = await query("SELECT billing_month FROM merchant_fee_events WHERE source_id = $1", [refundId])
    expect(refund.rows[0].billing_month).toBe("2025-03")
    const aprilClient = await scopedPool.connect()
    try {
      await aprilClient.query("BEGIN")
      const april = await issueMerchantFeeInvoice(aprilClient, email, "2025-04")
      expect(april.invoice.adjustments).toBe("-1000.00")
      expect(april.invoice.closing_carry).toBe("-1000.00")
      await aprilClient.query("COMMIT")
    } finally { aprilClient.release() }
  })

  it("blocks old instances from committing unclassified collection and refund transitions", async () => {
    const id = randomUUID()
    const refundId = randomUUID()
    await query(`INSERT INTO payment_links (id, merchant_email, reference_no, amount, status)
      VALUES ($1, $2, 'TEST-ROLLOUT-COLLECTION', 100, 'PENDING')`, [id, merchant])
    const oldInstance = await scopedPool.connect()
    try {
      await oldInstance.query("BEGIN")
      await oldInstance.query("UPDATE payment_links SET status = 'EXECUTED' WHERE id = $1", [id])
      await oldInstance.query(`INSERT INTO platform_fee_ledger
        (id, source_type, source_id, merchant_email, amount) VALUES ($1, 'COLLECTION', $2, $3, 0.50)`,
        [randomUUID(), id, merchant])
      await expect(oldInstance.query("COMMIT")).rejects.toThrow(/requires a merchant fee classification/)
    } finally {
      oldInstance.release()
    }
    expect((await query("SELECT status FROM payment_links WHERE id = $1", [id])).rows[0].status).toBe("PENDING")
    expect((await query("SELECT id FROM platform_fee_ledger WHERE source_id = $1", [id])).rowCount).toBe(0)
    await state.updatePaymentLinkStatus(id, "EXECUTED")
    await query(`INSERT INTO disbursements (id, status, merchant_email, refund_payment_id, amount, merchant_reference_no)
      VALUES ($1, 'PENDING', $2, $3, 100, 'TEST-ROLLOUT-REFUND')`, [refundId, merchant, id])
    await expect(query("UPDATE disbursements SET status = 'SUCCESS' WHERE id = $1", [refundId]))
      .rejects.toThrow(/refund settlement requires a merchant fee event/)
    await ledger.updateDisbursementStatus(refundId, "provider-id", "SUCCESS", null)
    await expect(query("UPDATE disbursements SET status = 'REVERSED' WHERE id = $1", [refundId]))
      .rejects.toThrow(/refund reversal requires a merchant fee event/)
    await ledger.updateDisbursementStatus(refundId, null, "REVERSED", null)
  })

  it("preserves refund and reversal observations when settlement rolls back and retries", async () => {
    const id = randomUUID()
    const refundId = randomUUID()
    await query(`INSERT INTO payment_links (id, merchant_email, reference_no, amount, status)
      VALUES ($1, $2, 'TEST-RETRY-COLLECTION', 200, 'PENDING')`, [id, merchant])
    await state.updatePaymentLinkStatus(id, "EXECUTED")
    await query(`INSERT INTO disbursements (id, status, merchant_email, refund_payment_id, amount, merchant_reference_no)
      VALUES ($1, 'PENDING', $2, $3, 200, 'TEST-RETRY-REFUND')`, [refundId, merchant, id])
    const failingLedger = createLedgerService({
      pool: scopedPool, queueSuccessfulTransaction: async () => {}, queueTransactionWebhook: async () => {},
      observeInvoiceRefundTransition: observeRefund,
      recordInvoiceRefundTransition: async (client, details) => {
        await recordInvoiceRefundTransition(client, details)
        throw new Error("Injected settlement failure")
      },
    })
    await expect(failingLedger.updateDisbursementStatus(refundId, "provider-id", "SUCCESS", null))
      .rejects.toThrow("Injected settlement failure")
    const first = await query("SELECT status, fee_refund_observed_at, fee_refund_occurred_at FROM disbursements WHERE id = $1", [refundId])
    expect(first.rows[0].status).toBe("PENDING")
    expect(first.rows[0].fee_refund_observed_at).not.toBeNull()
    expect((await query("SELECT id FROM merchant_fee_events WHERE source_id = $1", [refundId])).rowCount).toBe(0)
    await ledger.updateDisbursementStatus(refundId, "provider-id", "SUCCESS", null)
    const refund = await query("SELECT occurred_at FROM merchant_fee_events WHERE source_type = 'REFUND' AND source_id = $1", [refundId])
    expect(refund.rows[0].occurred_at.getTime()).toBe(first.rows[0].fee_refund_occurred_at.getTime())

    await expect(failingLedger.updateDisbursementStatus(refundId, null, "REVERSED", null))
      .rejects.toThrow("Injected settlement failure")
    const reversalObservation = await query("SELECT status, fee_refund_reversal_observed_at FROM disbursements WHERE id = $1", [refundId])
    expect(reversalObservation.rows[0].status).toBe("SUCCESS")
    expect(reversalObservation.rows[0].fee_refund_reversal_observed_at).not.toBeNull()
    await ledger.updateDisbursementStatus(refundId, null, "REVERSED", null)
    const reversal = await query("SELECT occurred_at FROM merchant_fee_events WHERE source_type = 'REFUND_REVERSAL' AND source_id = $1", [refundId])
    expect(reversal.rows[0].occurred_at.getTime()).toBe(reversalObservation.rows[0].fee_refund_reversal_observed_at.getTime())
  })

  it("serializes invoice payment against a concurrent transfer reservation", async () => {
    const email = `${randomUUID()}@example.test`
    const invoiceId = randomUUID()
    const key = randomUUID()
    const secret = new TextEncoder().encode("test-only-secret-at-least-32-bytes-long")
    await query("INSERT INTO merchant_accounts (email) VALUES ($1)", [email])
    await query(`INSERT INTO merchant_wallet_ledger
      (id, merchant_email, source_type, source_id, amount, reference_no)
      VALUES ($1, $2, 'COLLECTION', $3, 10, 'TEST-BALANCE')`, [randomUUID(), email, randomUUID()])
    await query(`INSERT INTO merchant_fee_invoices
      (id, merchant_email, billing_month, reference, collections, refunds, adjustments,
       opening_carry, net_collections, closing_carry, amount_due, issued_at, due_at)
      VALUES ($1, $2, '2025-01', 'TEST-INVOICE-RESERVATION', 1000, 0, 0, 0, 1000, 0, 5, NOW(), NOW() + INTERVAL '14 days')`,
      [invoiceId, email])
    const token = await issueInvoiceStepUp(secret, {
      merchantEmail: email, invoiceId, amount: "5.00", idempotencyKey: key,
    })
    const reservation = await scopedPool.connect()
    const payer = await scopedPool.connect()
    try {
      await reservation.query("BEGIN")
      await reservation.query("SELECT email FROM merchant_accounts WHERE email = $1 FOR UPDATE", [email])
      await payer.query("BEGIN")
      const payment = payMerchantFeeInvoice(payer, {
        merchantEmail: email, invoiceId, idempotencyKey: key, stepUpToken: token,
        jwtSecret: secret, getMerchantWalletState: ledger.getMerchantWalletState,
      })
      await reservation.query(`INSERT INTO disbursements
        (id, status, merchant_email, amount, merchant_reference_no)
        VALUES ($1, 'PENDING', $2, 6, 'TEST-RESERVATION')`, [randomUUID(), email])
      await reservation.query("COMMIT")
      await expect(payment).rejects.toThrow(/Insufficient available/)
      await payer.query("ROLLBACK")
      const posted = await query("SELECT 1 FROM merchant_fee_invoice_payments WHERE invoice_id = $1", [invoiceId])
      expect(posted.rowCount).toBe(0)
    } finally {
      reservation.release()
      payer.release()
    }
  })
})
