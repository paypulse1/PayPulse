import { randomUUID } from "node:crypto"
import pg from "pg"
import express from "express"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { issueInvoiceStepUp, verifyInvoiceStepUp } from "./merchant-invoice-security.js"
import { dispatchMerchantInvoiceEmails } from "./merchant-invoice-delivery.js"
import { issueDueMerchantFeeInvoices, queueOverdueMerchantFeeNotices } from "./merchant-invoice-scheduler.js"
import { createMerchantInvoiceRouter } from "./merchant-invoice-routes.js"
import { createMerchantInvoiceAdminRouter } from "./merchant-invoice-admin.js"
import { merchantFeeCutoverSchema, scheduleMerchantFeeCutover } from "./merchant-invoice-cutover.js"
import { classifyCollectionForInvoice } from "./merchant-invoice-classification.js"
import {
  initializeMerchantFeeBilling,
  issueMerchantFeeInvoice,
  merchantInvoiceSchema,
  payMerchantFeeInvoice,
  recordMerchantFeeEvent,
} from "./merchant-invoice-store.js"

const databaseUrl = process.env.TEST_DATABASE_URL
const integration = databaseUrl ? describe : describe.skip
const jwtSecret = new TextEncoder().encode("test-only-secret-at-least-32-bytes-long")

integration("merchant invoice store with PostgreSQL", () => {
  let pool
  let schema
  async function transaction(fn) {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await client.query(`SET LOCAL search_path TO ${schema}`)
      const result = await fn(client)
      await client.query("COMMIT")
      return result
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  }
  async function createMerchant() {
    const email = `${randomUUID()}@example.test`
    await transaction(async (client) => {
      await client.query("INSERT INTO merchant_accounts (email) VALUES ($1)", [email])
      await initializeMerchantFeeBilling(client, email, "2025-01")
    })
    return email
  }
  function event(email, sourceType, amount, occurredAt) {
    return { merchantEmail: email, sourceType, amount, occurredAt, sourceId: randomUUID() }
  }

  beforeAll(async () => {
    const url = new URL(databaseUrl)
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.pathname !== "/paypulse_test") {
      throw new Error("Invoice integration tests require the local paypulse_test database.")
    }
    pool = new pg.Pool({ connectionString: databaseUrl })
    schema = `invoice_test_${randomUUID().replaceAll("-", "")}`
    await pool.query(`CREATE SCHEMA ${schema}`)
    await transaction(async (client) => {
      await client.query("CREATE TABLE merchant_accounts (email TEXT PRIMARY KEY, active BOOLEAN NOT NULL DEFAULT TRUE, contact_person TEXT NOT NULL DEFAULT '', business_name TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())")
      await client.query("CREATE TABLE payment_links (id UUID PRIMARY KEY)")
      await client.query(merchantInvoiceSchema)
      await client.query(merchantFeeCutoverSchema)
      await client.query(`
        CREATE TABLE used_step_up_tokens (jti TEXT PRIMARY KEY, merchant_email TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL);
        CREATE TABLE merchant_wallet_ledger (
          id UUID PRIMARY KEY, merchant_email TEXT NOT NULL, source_type TEXT NOT NULL,
          source_id UUID NOT NULL, amount NUMERIC(18, 2) NOT NULL, reference_no TEXT NOT NULL,
          UNIQUE (source_type, source_id)
        );
        CREATE TABLE platform_fee_ledger (
          id UUID PRIMARY KEY, merchant_email TEXT NOT NULL, source_type TEXT NOT NULL,
          source_id UUID NOT NULL, amount NUMERIC(18, 2) NOT NULL, UNIQUE (source_type, source_id)
        );
        CREATE TABLE accounting_journal_entries (
          id UUID PRIMARY KEY, source_type TEXT NOT NULL, source_id UUID NOT NULL,
          reference TEXT NOT NULL, currency TEXT NOT NULL, UNIQUE (source_type, source_id)
        );
        CREATE TABLE accounting_journal_lines (
          id UUID PRIMARY KEY, entry_id UUID NOT NULL REFERENCES accounting_journal_entries(id),
          line_number INTEGER NOT NULL, account_code TEXT NOT NULL, side TEXT NOT NULL,
          amount NUMERIC(18, 2) NOT NULL
        );
      `)
    })
  })

  afterAll(async () => {
    if (pool) await pool.end()
  })

  it("issues sequential statements with refunds, carry-forward and late-event adjustments", async () => {
    const email = await createMerchant()
    const first = event(email, "COLLECTION", "1000.00", "2025-01-03T00:00:00Z")
    await transaction(async (client) => {
      expect((await recordMerchantFeeEvent(client, first)).created).toBe(true)
      expect((await recordMerchantFeeEvent(client, first)).created).toBe(false)
    })
    await expect(transaction((client) =>
      recordMerchantFeeEvent(client, { ...first, amount: "999.00" }),
    )).rejects.toThrow(/conflicts/)
    const january = await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01"))
    expect(january.invoice.amount_due).toBe("5.00")
    expect(new Date(january.invoice.due_at).getTime() - new Date(january.invoice.issued_at).getTime())
      .toBe(14 * 24 * 60 * 60 * 1000)
    expect((await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01"))).created).toBe(false)
    const secondCollection = event(email, "COLLECTION", "200.00", "2025-01-04T00:00:00Z")
    await transaction(async (client) => {
      await recordMerchantFeeEvent(client, secondCollection)
      await recordMerchantFeeEvent(client, {
        ...event(email, "REFUND", "1000.00", "2025-02-02T00:00:00Z"),
        collectionSourceId: first.sourceId,
      })
      await recordMerchantFeeEvent(client, {
        ...event(email, "REFUND", "200.00", "2025-02-02T00:00:00Z"),
        collectionSourceId: secondCollection.sourceId,
      })
      await recordMerchantFeeEvent(client, event(email, "COLLECTION", "100.00", "2025-01-05T00:00:00Z"))
    })
    const february = await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-02"))
    expect(february.invoice.adjustments).toBe("300.00")
    expect(february.invoice.refunds).toBe("1200.00")
    expect(february.invoice.closing_carry).toBe("-900.00")
    expect(february.invoice.amount_due).toBe("0.00")
    await transaction((client) =>
      recordMerchantFeeEvent(client, event(email, "COLLECTION", "1300.00", "2025-03-04T00:00:00Z")),
    )
    const march = await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-03"))
    expect(march.invoice.opening_carry).toBe("-900.00")
    expect(march.invoice.amount_due).toBe("2.00")
    await expect(transaction((client) => issueMerchantFeeInvoice(client, email, "2025-05")))
      .rejects.toThrow(/consecutive/)
  })

  it("serializes concurrent issuance and creates one durable email outbox record", async () => {
    const email = await createMerchant()
    const results = await Promise.all([
      transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01")),
      transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01")),
    ])
    expect(results.filter((result) => result.created)).toHaveLength(1)
    expect(results[0].invoice.id).toBe(results[1].invoice.id)
    await transaction(async (client) => {
      const result = await client.query(
        "SELECT COUNT(*)::int AS count FROM merchant_fee_invoice_email_outbox WHERE invoice_id = $1",
        [results[0].invoice.id],
      )
      expect(result.rows[0].count).toBe(1)
    })
  })

  it("protects financial snapshots and billed events from modification or deletion", async () => {
      const email = await createMerchant()
      const collection = event(email, "COLLECTION", "1000.00", "2025-01-03T00:00:00Z")
      await transaction((client) => recordMerchantFeeEvent(client, collection))
      const invoice = (await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01"))).invoice
      await expect(transaction((client) =>
        client.query("UPDATE merchant_fee_invoices SET amount_due = 0 WHERE id = $1", [invoice.id]),
      )).rejects.toThrow(/immutable/)
      await expect(transaction((client) =>
        client.query("UPDATE merchant_fee_events SET invoice_id = NULL WHERE source_id = $1", [collection.sourceId]),
      )).rejects.toThrow(/immutable/)
      await expect(transaction((client) =>
        client.query("DELETE FROM merchant_fee_events WHERE source_id = $1", [collection.sourceId]),
      )).rejects.toThrow(/cannot be deleted/)
      await transaction((client) => client.query(merchantInvoiceSchema))
  })

  it("rejects refunds of ineligible or already fully refunded collections", async () => {
    const email = await createMerchant()
    const collection = event(email, "COLLECTION", "25.00", "2025-01-03T00:00:00Z")
    const refund = {
      ...event(email, "REFUND", "25.00", "2025-02-02T00:00:00Z"),
      collectionSourceId: collection.sourceId,
    }
    await expect(transaction((client) => recordMerchantFeeEvent(client, refund)))
      .rejects.toThrow(/eligible collection/)
    await transaction(async (client) => {
      await recordMerchantFeeEvent(client, collection)
      await recordMerchantFeeEvent(client, refund)
      expect((await recordMerchantFeeEvent(client, refund)).created).toBe(false)
    })
    await expect(transaction((client) => recordMerchantFeeEvent(client, {
      ...refund, sourceId: randomUUID(), amount: "0.01",
    }))).rejects.toThrow(/eligible collection/)
  })

  it("adds a reversed refund back as an adjustment and allows a later refund", async () => {
    const email = await createMerchant()
    const collection = event(email, "COLLECTION", "100.00", "2025-01-03T00:00:00Z")
    const refund = {
      ...event(email, "REFUND", "100.00", "2025-02-02T00:00:00Z"),
      collectionSourceId: collection.sourceId,
    }
    const reversal = {
      ...event(email, "REFUND_REVERSAL", "100.00", "2025-03-02T00:00:00Z"),
      collectionSourceId: collection.sourceId, refundSourceId: refund.sourceId,
    }
    await transaction(async (client) => {
      await recordMerchantFeeEvent(client, collection)
      await issueMerchantFeeInvoice(client, email, "2025-01")
      await recordMerchantFeeEvent(client, refund)
      await issueMerchantFeeInvoice(client, email, "2025-02")
      expect((await recordMerchantFeeEvent(client, reversal)).created).toBe(true)
      expect((await recordMerchantFeeEvent(client, reversal)).created).toBe(false)
    })
    const march = await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-03"))
    expect(march.invoice.adjustments).toBe("100.00")
    expect(march.invoice.opening_carry).toBe("-100.00")
    expect(march.invoice.amount_due).toBe("0.00")
    await transaction(async (client) => {
      await recordMerchantFeeEvent(client, {
        ...event(email, "REFUND", "100.00", "2025-04-02T00:00:00Z"),
        collectionSourceId: collection.sourceId,
      })
      expect((await recordMerchantFeeEvent(client, refund)).created).toBe(false)
    })
    await expect(transaction((client) => recordMerchantFeeEvent(client, {
      ...reversal, sourceId: randomUUID(),
    }))).rejects.toThrow()
    await expect(transaction((client) => recordMerchantFeeEvent(client, {
      ...reversal, sourceId: randomUUID(), amount: "1.00",
    }))).rejects.toThrow(/eligible refund/)
  })

  it("rolls the statement, event assignment, carry and outbox back together", async () => {
    const email = await createMerchant()
    await transaction((client) =>
      recordMerchantFeeEvent(client, event(email, "COLLECTION", "50.00", "2025-01-08T00:00:00Z")),
    )
    await expect(transaction(async (client) => {
      await issueMerchantFeeInvoice(client, email, "2025-01")
      throw new Error("rollback test")
    })).rejects.toThrow("rollback test")
    const result = await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01"))
    expect(result.created).toBe(true)
    expect(result.invoice.amount_due).toBe("0.25")
  })

  it("serializes payments, debits the available wallet and posts one balanced journal", async () => {
    const email = await createMerchant()
    await transaction((client) =>
      recordMerchantFeeEvent(client, event(email, "COLLECTION", "1000.00", "2025-01-08T00:00:00Z")),
    )
    const invoice = (await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01"))).invoice
    const input = {
      merchantEmail: email,
      invoiceId: invoice.id,
      idempotencyKey: randomUUID(),
      jwtSecret,
      getMerchantWalletState: async () => ({ balance_exact: "15.00", reserved_exact: "10.00" }),
    }
    input.stepUpToken = await issueInvoiceStepUp(jwtSecret, {
      ...input, amount: invoice.amount_due,
    })
    const paid = await Promise.all([
      transaction((client) => payMerchantFeeInvoice(client, input)),
      transaction((client) => payMerchantFeeInvoice(client, input)),
    ])
    expect(paid.filter((result) => result.created)).toHaveLength(1)
    await transaction(async (client) => {
      const ledger = await client.query(
        "SELECT amount::text FROM merchant_wallet_ledger WHERE source_id = $1", [invoice.id],
      )
      const fees = await client.query(
        "SELECT amount::text FROM platform_fee_ledger WHERE source_id = $1", [invoice.id],
      )
      const journal = await client.query(
        `SELECT side, amount::text FROM accounting_journal_lines
         JOIN accounting_journal_entries ON accounting_journal_entries.id = entry_id
         WHERE source_id = $1 ORDER BY side`, [invoice.id],
      )
      expect(ledger.rows).toEqual([{ amount: "-5.00" }])
      expect(fees.rows).toEqual([{ amount: "5.00" }])
      expect(journal.rows).toEqual([
        { side: "credit", amount: "5.00" }, { side: "debit", amount: "5.00" },
      ])
    })
    const newKey = randomUUID()
    const newToken = await issueInvoiceStepUp(jwtSecret, {
      ...input, amount: invoice.amount_due, idempotencyKey: newKey,
    })
    await expect(transaction((client) => payMerchantFeeInvoice(client, {
      ...input, idempotencyKey: newKey, stepUpToken: newToken,
    }))).rejects.toThrow(/already been paid/)
  })

  it("rejects insufficient funds, disabled accounts, and replayed step-up tokens", async () => {
    const email = await createMerchant()
    await transaction((client) =>
      recordMerchantFeeEvent(client, event(email, "COLLECTION", "1000.00", "2025-01-08T00:00:00Z")),
    )
    const invoice = (await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01"))).invoice
    const input = {
      merchantEmail: email, invoiceId: invoice.id, idempotencyKey: randomUUID(),
      jwtSecret,
      getMerchantWalletState: async () => ({ balance_exact: "10.00", reserved_exact: "6.00" }),
    }
    input.stepUpToken = await issueInvoiceStepUp(jwtSecret, {
      ...input, amount: invoice.amount_due,
    })
    const stepUp = await verifyInvoiceStepUp(jwtSecret, input.stepUpToken, {
      ...input, amount: invoice.amount_due,
    })
    await expect(transaction((client) => payMerchantFeeInvoice(client, input))).rejects.toThrow(/Insufficient/)
    await transaction((client) => client.query("UPDATE merchant_accounts SET active = FALSE WHERE email = $1", [email]))
    await expect(transaction((client) => payMerchantFeeInvoice(client, input))).rejects.toThrow(/must be active/)
    await transaction(async (client) => {
      await client.query("UPDATE merchant_accounts SET active = TRUE WHERE email = $1", [email])
      await client.query(
        "INSERT INTO used_step_up_tokens VALUES ($1, $2, NOW() + INTERVAL '2 minutes')",
        [stepUp.jti, email],
      )
    })
    await expect(transaction((client) => payMerchantFeeInvoice(client, {
      ...input, getMerchantWalletState: async () => ({ balance_exact: "10.00", reserved_exact: "0.00" }),
    }))).rejects.toThrow(/already been used/)
  })

  it("claims invoice email once and retries failed provider delivery", async () => {
    await transaction((client) => client.query(
      "UPDATE merchant_fee_invoice_email_outbox SET next_attempt_at = NOW() + INTERVAL '1 day'",
    ))
    const email = await createMerchant()
    const invoice = (await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01"))).invoice
    const scopedPool = {
      query: (sql, params) => transaction((client) => client.query(sql, params)),
    }
    let attempts = 0
    const payloads = []
    const options = {
      pool: scopedPool,
      from: "billing@example.test",
      apiKey: "test-only",
      portalUrl: "https://merchant.example.test/login",
      logger: { error: () => {} },
      fetchImpl: async (url, request) => {
        expect(url).toBe("https://api.resend.com/emails")
        expect(request.headers["Idempotency-Key"]).toBe(`merchant-invoice/${invoice.id}`)
        expect(JSON.parse(request.body).to).toEqual([email])
        payloads.push(request.body)
        attempts += 1
        return { ok: attempts > 1, status: 503 }
      },
    }
    await dispatchMerchantInvoiceEmails(options)
    await transaction(async (client) => {
      const { rows } = await client.query(
        "SELECT attempts, sent_at, last_error FROM merchant_fee_invoice_email_outbox WHERE invoice_id = $1",
        [invoice.id],
      )
      expect(rows[0].attempts).toBe(1)
      expect(rows[0].sent_at).toBeNull()
      expect(rows[0].last_error).toContain("503")
      await client.query(
        "UPDATE merchant_fee_invoice_email_outbox SET next_attempt_at = NOW() WHERE invoice_id = $1",
        [invoice.id],
      )
      await client.query("UPDATE merchant_accounts SET contact_person = 'Changed name' WHERE email = $1", [email])
    })
    const results = await Promise.all([
      dispatchMerchantInvoiceEmails(options),
      dispatchMerchantInvoiceEmails(options),
    ])
    expect(results.reduce((sum, result) => sum + result.claimed, 0)).toBe(1)
    expect(attempts).toBe(2)
    expect(payloads[0]).toBe(payloads[1])
    await transaction(async (client) => {
      const { rows } = await client.query(
        "SELECT sent_at, last_error FROM merchant_fee_invoice_email_outbox WHERE invoice_id = $1",
        [invoice.id],
      )
      expect(rows[0].sent_at).not.toBeNull()
      expect(rows[0].last_error).toBeNull()
    })
  })

  it("holds ambiguous email delivery for manual review before the idempotency window expires", async () => {
      await transaction((client) => client.query(
        "UPDATE merchant_fee_invoice_email_outbox SET next_attempt_at = NOW() + INTERVAL '1 day'",
      ))
      const email = await createMerchant()
      const invoice = (await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01"))).invoice
      await transaction((client) => client.query(
        "UPDATE merchant_fee_invoice_email_outbox SET first_attempt_at = NOW() - INTERVAL '23 hours 1 minute' WHERE invoice_id = $1",
        [invoice.id],
      ))
      let sent = 0
      await dispatchMerchantInvoiceEmails({
        pool: { query: (sql, params) => transaction((client) => client.query(sql, params)) },
        from: "billing@example.test", apiKey: "test-only", portalUrl: "https://merchant.example.test/login",
        logger: { error: () => {} }, fetchImpl: async () => { sent += 1; return { ok: true } },
      })
      expect(sent).toBe(0)
      const result = await transaction((client) => client.query(
        "SELECT manual_review_at, last_error FROM merchant_fee_invoice_email_outbox WHERE invoice_id = $1", [invoice.id],
      ))
      expect(result.rows[0].manual_review_at).not.toBeNull()
      expect(result.rows[0].last_error).toContain("idempotency window")
  })

  it("queues overdue notices once and cancels reminders paid before dispatch", async () => {
    const email = await createMerchant()
    const unpaid = randomUUID()
    const paid = randomUUID()
    const zero = randomUUID()
    await transaction(async (client) => {
      for (const [id, amount] of [[unpaid, "5.00"], [paid, "5.00"], [zero, "0.00"]]) {
        await client.query(
          `INSERT INTO merchant_fee_invoices
           (id, merchant_email, billing_month, reference, collections, refunds, adjustments,
            opening_carry, net_collections, closing_carry, amount_due, issued_at, due_at)
           VALUES ($1, $2, $3, $4, 1000, 0, 0, 0, 1000, 0, $5, NOW() - INTERVAL '30 days', NOW() - INTERVAL '16 days')`,
          [id, email, id === unpaid ? "2023-01" : id === paid ? "2023-02" : "2023-03", `INV-2023-01-${id}`, amount],
        )
      }
    })
    const scopedPool = { query: (sql, params) => transaction((client) => client.query(sql, params)) }
    const results = await Promise.all([
      queueOverdueMerchantFeeNotices(scopedPool),
      queueOverdueMerchantFeeNotices(scopedPool),
    ])
    expect(results.reduce((sum, item) => sum + item.queued, 0)).toBe(2)
    await transaction((client) => client.query(
      `INSERT INTO merchant_fee_invoice_payments (invoice_id, merchant_email, idempotency_key, amount)
       VALUES ($1, $2, 'test-key', 5)`, [paid, email],
    ))
    const deliveries = []
    await dispatchMerchantInvoiceEmails({
      pool: scopedPool, kind: "overdue", from: "billing@example.test", apiKey: "test-only",
      portalUrl: "https://merchant.example.test/login", logger: { error: () => {} },
      fetchImpl: async (url, request) => {
        deliveries.push({ key: request.headers["Idempotency-Key"], body: JSON.parse(request.body) })
        return { ok: true }
      },
    })
    expect(deliveries).toHaveLength(1)
    expect(deliveries[0].key).toBe(`merchant-invoice/overdue/${unpaid}`)
    expect(deliveries[0].body.subject).toContain("overdue")
    const rows = await transaction((client) => client.query(
      "SELECT invoice_id, sent_at, cancelled_at FROM merchant_fee_invoice_overdue_email_outbox ORDER BY invoice_id",
    ))
    expect(rows.rows.find((row) => row.invoice_id === unpaid).sent_at).not.toBeNull()
    expect(rows.rows.find((row) => row.invoice_id === paid).cancelled_at).not.toBeNull()
  })

  it("catches up zero statements in order, including for an inactive merchant", async () => {
      const email = `${randomUUID()}@example.test`
      await transaction(async (client) => {
        await client.query(
          "UPDATE merchant_fee_billing_state SET last_month = TO_CHAR(NOW() AT TIME ZONE 'Asia/Manila', 'YYYY-MM')",
        )
        await client.query("INSERT INTO merchant_accounts (email, active) VALUES ($1, FALSE)", [email])
        await initializeMerchantFeeBilling(client, email, "2025-01")
      })
      const scopedPool = {
        connect: async () => {
          const client = await pool.connect()
          await client.query(`SET search_path TO ${schema}`)
          return client
        },
      }
      const result = await issueDueMerchantFeeInvoices(scopedPool, { limit: 2 })
      expect(result.issued).toBe(2)
      await transaction(async (client) => {
        const { rows } = await client.query(
          `SELECT billing_month, amount_due::text FROM merchant_fee_invoices
           WHERE merchant_email = $1 ORDER BY billing_month`,
          [email],
        )
        expect(rows).toEqual([
          { billing_month: "2025-01", amount_due: "0.00" },
          { billing_month: "2025-02", amount_due: "0.00" },
        ])
    })
  })

  it("restricts invoice lookup and payment to the authenticated merchant", async () => {
      const email = await createMerchant()
      const other = await createMerchant()
      await transaction((client) =>
        recordMerchantFeeEvent(client, event(email, "COLLECTION", "1000.00", "2025-01-08T00:00:00Z")),
      )
      const invoice = (await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01"))).invoice
      const scopedPool = {
        query: (sql, params) => transaction((client) => client.query(sql, params)),
        connect: async () => {
          const client = await pool.connect()
          await client.query(`SET search_path TO ${schema}`)
          return client
        },
      }
      const app = express()
      app.use(express.json())
      app.use((req, res, next) => {
        req.merchantEmail = req.get("X-Test-Merchant")
        req.adminRole = req.get("X-Test-Role")
        next()
      })
      app.use("/invoices", createMerchantInvoiceRouter({
        pool: scopedPool,
        jwtSecret,
        verifyPin: async (merchant, pin) => pin === "1234"
          ? { status: 200 } : { status: 403, error: "Invalid MPIN" },
        verifyBiometric: async () => ({ status: 403, error: "Invalid biometric" }),
        getMerchantWalletState: async () => ({ balance_exact: "5.00", reserved_exact: "0.00" }),
        requireInteractiveSession: (req, res, next) => next(),
        authorizationLimiter: (req, res, next) => next(),
      }))
      app.use("/admin-invoices", createMerchantInvoiceAdminRouter({ pool: scopedPool }))
      const server = await new Promise((resolve) => {
        const listening = app.listen(0, "127.0.0.1", () => resolve(listening))
      })
      try {
        const base = `http://127.0.0.1:${server.address().port}/invoices`
        const key = randomUUID()
        const call = (path, merchant, body, headers = {}) => fetch(base + path, {
          method: body ? "POST" : "GET",
          headers: { "Content-Type": "application/json", "X-Test-Merchant": merchant, ...headers },
          ...(body ? { body: JSON.stringify(body) } : {}),
        })
        const otherList = await call("/", other)
        expect(await otherList.json()).toEqual({ items: [], nextBefore: null })
        const otherAuth = await call(`/${invoice.id}/authorize`, other, {
          method: "pin", pin: "1234", idempotencyKey: key,
        })
        expect(otherAuth.status).toBe(404)
        const wrongPin = await call(`/${invoice.id}/authorize`, email, {
          method: "pin", pin: "0000", idempotencyKey: key,
        })
        expect(wrongPin.status).toBe(403)
        const auth = await call(`/${invoice.id}/authorize`, email, {
          method: "pin", pin: "1234", idempotencyKey: key,
        })
        const { stepUpToken } = await auth.json()
        const headers = { "Idempotency-Key": key, "X-Step-Up-Token": stepUpToken }
        const invalidAlgorithm = await call(`/${invoice.id}/pay`, email, {}, {
          "Idempotency-Key": key,
          "X-Step-Up-Token": "eyJhbGciOiJub25lIn0.e30.",
        })
        expect(invalidAlgorithm.status).toBe(403)
        const wrongMerchant = await call(`/${invoice.id}/pay`, other, {}, headers)
        expect(wrongMerchant.status).toBe(404)
        const paid = await call(`/${invoice.id}/pay`, email, {}, headers)
        expect(paid.status).toBe(200)
        expect((await paid.json()).created).toBe(true)
        const replay = await call(`/${invoice.id}/pay`, email, {}, headers)
        expect(replay.status).toBe(200)
        expect((await replay.json()).created).toBe(false)
        const list = await call("/", email)
        expect((await list.json()).items[0]).toMatchObject({ id: invoice.id, status: "paid", amountDue: "5.00" })
        const adminBase = `http://127.0.0.1:${server.address().port}/admin-invoices`
        const denied = await fetch(adminBase, { headers: { "X-Test-Role": "compliance" } })
        expect(denied.status).toBe(403)
        const admin = await fetch(adminBase, { headers: { "X-Test-Role": "finance" } })
        expect((await admin.json()).items).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: invoice.id, status: "paid", merchantEmail: email }),
        ]))
        const badCursor = await fetch(`${adminBase}?before=bad`, { headers: { "X-Test-Role": "finance" } })
        expect(badCursor.status).toBe(400)
      } finally {
        await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
      }
  })

  it("requires approval to resolve an uncertain email and creates a new retry generation", async () => {
    await transaction((client) => client.query(
      "UPDATE merchant_fee_invoice_email_outbox SET next_attempt_at = NOW() + INTERVAL '1 day'",
    ))
    const email = await createMerchant()
    const invoice = (await transaction((client) => issueMerchantFeeInvoice(client, email, "2025-01"))).invoice
    await transaction((client) => client.query(
      `UPDATE merchant_fee_invoice_email_outbox SET manual_review_at = NOW(),
        first_attempt_at = NOW() - INTERVAL '1 day', last_error = 'unknown provider outcome',
        delivery_payload = $2::jsonb WHERE invoice_id = $1`,
      [invoice.id, JSON.stringify({ to: [email], subject: "Previous attempt" })],
    ))
    const approvalId = randomUUID()
    let approved = false
    const scopedPool = {
      query: (sql, params) => transaction((client) => client.query(sql, params)),
      connect: async () => {
        const client = await pool.connect()
        await client.query(`SET search_path TO ${schema}`)
        return client
      },
    }
    const app = express()
    app.use(express.json())
    app.use((req, res, next) => {
      req.adminRole = req.get("X-Test-Role")
      req.adminEmail = "operator@example.test"
      next()
    })
    app.use("/admin", createMerchantInvoiceAdminRouter({
      pool: scopedPool,
      prepareAdminApproval: async ({ req, res }) => {
        if (!req.body.approvalRequestId)
          return { response: res.status(202).json({ approvalRequired: true, approvalRequestId: approvalId }) }
        if (!approved || req.body.approvalRequestId !== approvalId)
          return { error: res.status(409).json({ error: "Approval required" }) }
        return { requestId: approvalId }
      },
      consumeAdminApproval: async () => approved,
      recordAdminAuditEvent: async () => {},
    }))
    const server = await new Promise((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening))
    })
    try {
      const url = `http://127.0.0.1:${server.address().port}/admin/${invoice.id}/emails/initial/resolve`
      const send = (role, data) => fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json", "X-Test-Role": role },
        body: JSON.stringify(data),
      })
      const body = { decision: "retry", evidence: "Provider confirmed request was not accepted" }
      expect((await send("auditor", body)).status).toBe(403)
      expect((await send("finance", { ...body, evidence: "short" })).status).toBe(400)
      expect((await send("finance", body)).status).toBe(202)
      expect((await send("finance", { ...body, approvalRequestId: approvalId })).status).toBe(409)
      approved = true
      expect((await send("finance", { ...body, approvalRequestId: approvalId })).status).toBe(200)
      expect((await send("finance", { ...body, approvalRequestId: approvalId })).status).toBe(409)
      const review = await transaction((client) => client.query(
        "SELECT decision, delivery_generation, last_error FROM merchant_fee_invoice_email_reviews WHERE invoice_id = $1", [invoice.id],
      ))
      expect(review.rows).toEqual([{ decision: "retry", delivery_generation: 0, last_error: "unknown provider outcome" }])
      await expect(transaction((client) => client.query(
        "DELETE FROM merchant_fee_invoice_email_reviews WHERE invoice_id = $1", [invoice.id],
      ))).rejects.toThrow(/immutable/)
      const keys = []
      await dispatchMerchantInvoiceEmails({
        pool: scopedPool, from: "billing@example.test", apiKey: "test", portalUrl: "https://portal.example.test",
        fetchImpl: async (_url, request) => {
          keys.push(request.headers["Idempotency-Key"])
          return { ok: true }
        },
      })
      expect(keys).toEqual([`merchant-invoice/${invoice.id}/retry/1`])
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    }
  })

  it("schedules a single immutable Manila month-boundary cutover", async () => {
    const [first, second] = await Promise.all([
      transaction((client) => scheduleMerchantFeeCutover(client, "admin@example.test")),
      transaction((client) => scheduleMerchantFeeCutover(client, "admin@example.test")),
    ])
    expect([first, second].filter((result) => result.created)).toHaveLength(1)
    expect(first.starts_at.getTime()).toBe(second.starts_at.getTime())
    expect(first.starts_at.getTime()).toBeGreaterThan(first.scheduled_at.getTime())
    await transaction(async (client) => {
      const { rows } = await client.query(
        `SELECT EXTRACT(DAY FROM starts_at AT TIME ZONE 'Asia/Manila')::int AS day,
           EXTRACT(HOUR FROM starts_at AT TIME ZONE 'Asia/Manila')::int AS hour
         FROM merchant_fee_cutover`,
      )
      expect(rows[0]).toEqual({ day: 1, hour: 0 })
    })
    await expect(transaction((client) =>
      client.query("UPDATE merchant_fee_cutover SET scheduled_by = 'other@example.test'"),
    )).rejects.toThrow(/immutable/)
  })
})
