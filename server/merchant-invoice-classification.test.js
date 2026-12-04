import { randomUUID } from "node:crypto"
import pg from "pg"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { merchantFeeCutoverSchema } from "./merchant-invoice-cutover.js"
import { merchantInvoiceSchema } from "./merchant-invoice-store.js"
import { classifyCollectionForInvoice } from "./merchant-invoice-classification.js"
import { enrollMerchantFeeBilling } from "./merchant-invoice-scheduler.js"

const databaseUrl = process.env.TEST_DATABASE_URL
const integration = databaseUrl ? describe : describe.skip

integration("collection fee classification", () => {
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
  beforeAll(async () => {
    const url = new URL(databaseUrl)
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.pathname !== "/paypulse_test")
      throw new Error("Invoice integration tests require the local paypulse_test database.")
    pool = new pg.Pool({ connectionString: databaseUrl })
    schema = `classification_test_${randomUUID().replaceAll("-", "")}`
    await pool.query(`CREATE SCHEMA ${schema}`)
    await transaction(async (client) => {
      await client.query(`
        CREATE TABLE merchant_accounts (email TEXT PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE);
        CREATE TABLE payment_links (id UUID PRIMARY KEY);
        CREATE TABLE platform_fee_ledger (source_type TEXT NOT NULL, source_id UUID NOT NULL);
        CREATE TABLE merchant_wallet_ledger (source_type TEXT NOT NULL, source_id UUID NOT NULL);
        INSERT INTO merchant_accounts (email, created_at) VALUES ('merchant@example.test', '2025-01-01T00:00:00Z');
      `)
      await client.query(merchantInvoiceSchema)
      await client.query(merchantFeeCutoverSchema)
    })

  })
  afterAll(async () => { if (pool) await pool.end() })

  it("preserves pre-cutover and already-settled decisions, and records new invoice collections once", async () => {
    const old = randomUUID()
    const posted = randomUUID()
    const historical = randomUUID()
    const current = randomUUID()
    const details = (paymentId, firstSuccessfulTransition = true) => ({
      paymentId, merchantEmail: "merchant@example.test", amount: "1000.00", firstSuccessfulTransition,
      occurredAt: new Date(),
    })
    await transaction(async (client) => {
      for (const id of [old, posted, historical, current])
        await client.query("INSERT INTO payment_links (id) VALUES ($1)", [id])
      expect(await classifyCollectionForInvoice(client, details(old))).toBe("LEGACY")
      await client.query(
        `INSERT INTO merchant_fee_cutover (starts_at, scheduled_at, scheduled_by)
         VALUES ('2025-02-01 00:00:00 Asia/Manila', '2025-01-01 00:00:00 Asia/Manila', 'test')`,
      )
      await client.query(
        "INSERT INTO platform_fee_ledger (source_type, source_id) VALUES ('COLLECTION', $1)", [posted],
      )
      expect(await classifyCollectionForInvoice(client, details(old))).toBe("LEGACY")
      expect(await classifyCollectionForInvoice(client, details(posted))).toBe("LEGACY")
      expect(await classifyCollectionForInvoice(client, details(historical, false))).toBe("LEGACY")
      expect(await classifyCollectionForInvoice(client, details(current))).toBe("INVOICE")
      expect(await classifyCollectionForInvoice(client, details(current, false))).toBe("INVOICE")
      const events = await client.query("SELECT source_id, amount::text FROM merchant_fee_events")
      expect(events.rows).toEqual([{ source_id: current, amount: "1000.00" }])
    })
    await expect(transaction((client) => client.query(
      "UPDATE merchant_fee_collection_classifications SET fee_model = 'LEGACY' WHERE payment_id = $1", [current],
    ))).rejects.toThrow(/immutable/)
  })

  it("enrolls active merchants concurrently without enrolling inactive accounts", async () => {
    await transaction((client) => client.query(
      `INSERT INTO merchant_accounts (email, created_at, active) VALUES
        ('new-a@example.test', '2025-04-04T00:00:00Z', TRUE),
        ('new-b@example.test', '2025-01-04T00:00:00Z', TRUE),
        ('inactive@example.test', '2025-01-04T00:00:00Z', FALSE)`,
    ))
    const scopedPool = {
      connect: async () => {
        const client = await pool.connect()
        await client.query(`SET search_path TO ${schema}`)
        return client
      },
    }
    const result = await Promise.all([
      enrollMerchantFeeBilling(scopedPool), enrollMerchantFeeBilling(scopedPool),
    ])
    expect(result.reduce((sum, item) => sum + item.enrolled, 0)).toBe(2)
    const states = await transaction((client) => client.query(
      `SELECT merchant_email, first_month FROM merchant_fee_billing_state
       WHERE merchant_email <> 'merchant@example.test' ORDER BY merchant_email`,
    ))
    expect(states.rows).toEqual([
      { merchant_email: "new-a@example.test", first_month: "2025-04" },
      { merchant_email: "new-b@example.test", first_month: "2025-02" },
    ])
  })

  it("enrolls merchants transactionally when their active status changes after cutover", async () => {
    await transaction(async (client) => {
      await client.query(`INSERT INTO merchant_accounts (email, created_at, active) VALUES
        ('deactivated@example.test', '2025-01-01T00:00:00Z', TRUE),
        ('reactivated@example.test', '2025-01-01T00:00:00Z', FALSE)`)
      await client.query("UPDATE merchant_accounts SET active = FALSE WHERE email = 'deactivated@example.test'")
      await client.query("UPDATE merchant_accounts SET active = TRUE WHERE email = 'reactivated@example.test'")
      const { rows } = await client.query(`SELECT merchant_email, first_month,
        TO_CHAR(NOW() AT TIME ZONE 'Asia/Manila', 'YYYY-MM') AS current_month
        FROM merchant_fee_billing_state WHERE merchant_email IN
          ('deactivated@example.test', 'reactivated@example.test') ORDER BY merchant_email`)
      expect(rows).toHaveLength(2)
      expect(rows[0].first_month).toBe("2025-02")
      expect(rows[1].first_month).toBe(rows[1].current_month)
      const paymentId = randomUUID()
      await client.query("INSERT INTO payment_links (id) VALUES ($1)", [paymentId])
      expect(await classifyCollectionForInvoice(client, {
        paymentId, merchantEmail: "reactivated@example.test", amount: "1000.00",
        firstSuccessfulTransition: true, occurredAt: new Date(),
      })).toBe("INVOICE")
    })
  })
})
