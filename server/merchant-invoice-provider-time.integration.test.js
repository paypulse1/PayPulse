import { randomUUID } from "node:crypto"
import pg from "pg"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { observeInvoicePaymentSuccess } from "./merchant-invoice-provider-time.js"

const databaseUrl = process.env.TEST_DATABASE_URL
const integration = databaseUrl ? describe : describe.skip

integration("invoice provider observations against PostgreSQL", () => {
  let pool, query
  beforeAll(async () => {
    const url = new URL(databaseUrl)
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.pathname !== "/paypulse_test")
      throw new Error("Invoice integration tests require the local paypulse_test database.")
    pool = new pg.Pool({ connectionString: databaseUrl })
    const schema = `provider_time_test_${randomUUID().replaceAll("-", "")}`
    await pool.query(`CREATE SCHEMA ${schema}`)
    query = async (sql, params = []) => {
      const client = await pool.connect()
      try {
        await client.query(`SET search_path TO ${schema}`)
        return await client.query(sql, params)
      } finally {
        client.release()
      }
    }
    await query(`
      CREATE TABLE merchant_fee_cutover (singleton BOOLEAN PRIMARY KEY, starts_at TIMESTAMPTZ NOT NULL);
      CREATE TABLE payment_links (
        id UUID PRIMARY KEY, merchant_email TEXT, reference_no TEXT NOT NULL,
        payment_token TEXT, status TEXT NOT NULL, amount NUMERIC(18,2), currency TEXT,
        fee_success_observed_at TIMESTAMPTZ, fee_success_occurred_at TIMESTAMPTZ
      );
    `)
  })
  afterAll(async () => { if (pool) await pool.end() })

  it("observes a tokenless legacy collection before a future cutover", async () => {
    await query("INSERT INTO merchant_fee_cutover VALUES (true, NOW() + INTERVAL '1 day')")
    const id = randomUUID()
    await query(`INSERT INTO payment_links (id, merchant_email, reference_no, status, amount, currency)
      VALUES ($1, 'merchant@example.test', 'before', 'PENDING', 100, 'PHP')`, [id])
    const request = vi.fn()
    await observeInvoicePaymentSuccess({ query }, request, id)
    const { rows } = await query("SELECT fee_success_occurred_at FROM payment_links WHERE id = $1", [id])
    expect(rows[0].fee_success_occurred_at).toBeInstanceOf(Date)
    expect(request).not.toHaveBeenCalled()
  })

  it("keeps the first concurrent provider occurrence after cutover", async () => {
    await query("UPDATE merchant_fee_cutover SET starts_at = NOW() - INTERVAL '1 day'")
    const id = randomUUID()
    await query(`INSERT INTO payment_links (id, merchant_email, reference_no, payment_token, status, amount, currency)
      VALUES ($1, 'merchant@example.test', 'after', 'test-token', 'PENDING', 100, 'PHP')`, [id])
    let responses = 0
    let release
    const bothRequests = new Promise((resolve) => { release = resolve })
    const request = async () => {
      const index = responses++
      if (responses === 2) release()
      await bothRequests
      return { data: {
        id: "test-token", referenceNo: "after", paymentStatus: "EXECUTED", amount: 100,
        currency: "PHP", executedOn: index === 0 ? "2025-02-01T00:00:00Z" : "2025-02-02T00:00:00Z",
      } }
    }
    await Promise.all([
      observeInvoicePaymentSuccess({ query }, request, id),
      observeInvoicePaymentSuccess({ query }, request, id),
    ])
    const { rows } = await query("SELECT fee_success_occurred_at FROM payment_links WHERE id = $1", [id])
    const first = rows[0].fee_success_occurred_at.toISOString()
    expect(["2025-02-01T00:00:00.000Z", "2025-02-02T00:00:00.000Z"]).toContain(first)
    await observeInvoicePaymentSuccess({ query }, vi.fn(), id)
    const again = await query("SELECT fee_success_occurred_at FROM payment_links WHERE id = $1", [id])
    expect(again.rows[0].fee_success_occurred_at.toISOString()).toBe(first)
  })
})
