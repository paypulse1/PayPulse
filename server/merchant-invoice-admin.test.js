import { randomUUID } from "node:crypto"
import express from "express"
import { describe, expect, it } from "vitest"
import { createMerchantInvoiceAdminRouter } from "./merchant-invoice-admin.js"

describe("merchant invoice email review", () => {
  it("allows finance to resolve a review directly while keeping evidence and audit records", async () => {
    const invoiceId = randomUUID()
    let pending = true
    const reviews = []
    const audit = []
    const client = {
      async query(sql, params) {
        if (sql.includes("SELECT * FROM merchant_fee_invoice_email_outbox")) {
          return {
            rows: [{
              manual_review_at: pending ? new Date() : null,
              sent_at: null,
              delivery_generation: 0,
              delivery_payload: null,
              first_attempt_at: null,
              last_error: "unknown",
            }],
          }
        }
        if (sql.includes("INSERT INTO merchant_fee_invoice_email_reviews")) {
          reviews.push(params)
        }
        if (sql.includes("UPDATE merchant_fee_invoice_email_outbox")) {
          pending = false
        }
        return { rows: [], rowCount: 0 }
      },
      release() {},
    }
    const pool = {
      async query() {
        return pending
          ? { rows: [{ delivery_generation: 0 }], rowCount: 1 }
          : { rows: [], rowCount: 0 }
      },
      async connect() { return client },
    }
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.adminRole = req.get("X-Test-Role")
      req.adminEmail = "operator@example.test"
      next()
    })
    app.use("/admin", createMerchantInvoiceAdminRouter({
      pool,
      recordAdminAuditEvent: async (_client, event) => audit.push(event),
    }))
    const server = await new Promise((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening))
    })
    try {
      const url = `http://127.0.0.1:${server.address().port}/admin/${invoiceId}/emails/initial/resolve`
      const send = (role, evidence) => fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Test-Role": role },
        body: JSON.stringify({ decision: "retry", evidence }),
      })
      expect((await send("auditor", "Provider confirmed no delivery")).status).toBe(403)
      expect((await send("finance", "short")).status).toBe(400)
      const response = await send("finance", "Provider confirmed no delivery")
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ id: invoiceId, status: "queued" })
      expect((await send("finance", "Provider confirmed no delivery")).status).toBe(409)
      expect(reviews).toHaveLength(1)
      expect(reviews[0]).toContain("operator@example.test")
      expect(reviews[0]).toContain("Provider confirmed no delivery")
      expect(audit).toHaveLength(1)
      expect(audit[0]).toMatchObject({ actor: "operator@example.test", target: invoiceId })
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    }
  })
})
