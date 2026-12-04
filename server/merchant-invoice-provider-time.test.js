import { describe, expect, it, vi } from "vitest"
import { observeInvoiceDisbursement, observeInvoicePaymentSuccess } from "./merchant-invoice-provider-time.js"

describe("SwiftPay invoice event times", () => {
  const payment = {
    merchant_email: "merchant@example.test", reference_no: "reference-1",
    payment_token: "test-token", status: "PENDING", fee_success_occurred_at: null,
    amount: "100.00", currency: "PHP",
  }
  const refund = {
    swiftpay_id: "provider-id", merchant_reference_no: "refund-1",
    status: "PENDING", fee_refund_occurred_at: null, fee_model: "INVOICE", amount: "100.00",
  }
  function database(row) {
    return { query: vi.fn().mockResolvedValueOnce({ rows: [row] }).mockResolvedValue({ rows: [], rowCount: 0 }) }
  }

  it("persists the documented payment execution time and rejects mismatched responses", async () => {
    const db = database(payment)
    const request = vi.fn().mockResolvedValue({ data: {
      id: "test-token", paymentStatus: "EXECUTED", referenceNo: "reference-1", amount: 100, currency: "PHP", executedOn: "2025-03-01T00:00:00+08:00",
    } })
    await observeInvoicePaymentSuccess(db, request, "payment-1")
    expect(db.query.mock.calls[2][1]).toEqual(["payment-1", "2025-02-28T16:00:00.000Z"])
    const invalid = database(payment)
    await expect(observeInvoicePaymentSuccess(invalid, async () => ({ data: {
      paymentStatus: "EXECUTED", referenceNo: "wrong", executedOn: "2025-03-01T00:00:00Z",
    } }), "payment-1")).rejects.toThrow(/do not match/)
    expect(invalid.query).toHaveBeenCalledTimes(2)
  })

  it.each([undefined, "2025-02-28", "2025-02-30T00:00:00Z", "not-a-date", "2100-01-01T00:00:00Z"])(
    "rejects a missing, ambiguous or invalid provider execution time: %s", async (executedOn) => {
      const db = database(payment)
      await expect(observeInvoicePaymentSuccess(db, async () => ({ data: {
        id: "test-token", paymentStatus: "EXECUTED", referenceNo: "reference-1", amount: 100, currency: "PHP", executedOn,
      } }), "payment-1")).rejects.toThrow(/timestamp/)
      expect(db.query).toHaveBeenCalledTimes(2)
    },
  )

  it("uses the documented disbursement settlement time only for the matching refund", async () => {
    const db = database(refund)
    const request = vi.fn().mockResolvedValue({ data: {
      id: "provider-id", status: "EXECUTED", merchantReferenceNo: "refund-1",
      settlementTime: "2025-03-01T00:00:00+08:00", creditInformation: { amount: 100 },
    } })
    await observeInvoiceDisbursement(db, request, "refund-id", "provider-id", "EXECUTED")
    expect(request).toHaveBeenCalledWith("/disbursements/provider-id")
    expect(db.query.mock.calls[1][1]).toEqual(["refund-id", "2025-02-28T16:00:00.000Z", "EXECUTED"])
    const invalid = database(refund)
    await expect(observeInvoiceDisbursement(invalid, async () => ({ data: {
      id: "provider-id", status: "EXECUTED", merchantReferenceNo: "other",
      settlementTime: "2025-03-01T00:00:00Z",
    } }), "refund-id", "provider-id", "EXECUTED")).rejects.toThrow(/do not match/)
    expect(invalid.query).toHaveBeenCalledTimes(1)
  })

  it("does not fetch or replace a previously recorded provider occurrence time", async () => {
    const db = database({ ...payment, fee_success_occurred_at: new Date() })
    const request = vi.fn()
    await observeInvoicePaymentSuccess(db, request, "payment-1")
    expect(request).not.toHaveBeenCalled()
    expect(db.query).toHaveBeenCalledTimes(1)
  })

  it("preserves legacy collections before cutover without requiring a payment token", async () => {
    const db = database({ ...payment, payment_token: null })
    db.query.mockResolvedValueOnce({ rows: [{ id: "payment-1" }], rowCount: 1 })
    const request = vi.fn()
    await observeInvoicePaymentSuccess(db, request, "payment-1")
    expect(request).not.toHaveBeenCalled()
    expect(db.query).toHaveBeenCalledTimes(2)
  })

  it.each([
    ["id", "another-token"], ["referenceNo", "another-reference"],
    ["paymentStatus", "PENDING"], ["currency", "USD"], ["amount", 99],
  ])("rejects a provider payment with a different %s", async (field, value) => {
    const db = database(payment)
    const data = {
      id: "test-token", paymentStatus: "EXECUTED", referenceNo: "reference-1",
      amount: 100, currency: "PHP", executedOn: "2025-03-01T00:00:00Z",
      [field]: value,
    }
    await expect(observeInvoicePaymentSuccess(db, async () => ({ data }), "payment-1"))
      .rejects.toThrow(/do not match/)
    expect(db.query).toHaveBeenCalledTimes(2)
  })

  it("propagates provider errors without recording a post-cutover occurrence", async () => {
    const db = database(payment)
    await expect(observeInvoicePaymentSuccess(db, async () => {
      throw new Error("SwiftPay unavailable")
    }, "payment-1")).rejects.toThrow("SwiftPay unavailable")
    expect(db.query).toHaveBeenCalledTimes(2)
  })

  it("rejects a refund whose provider amount differs", async () => {
    const db = database(refund)
    await expect(observeInvoiceDisbursement(db, async () => ({ data: {
      id: "provider-id", status: "EXECUTED", merchantReferenceNo: "refund-1",
      settlementTime: "2025-03-01T00:00:00Z", creditInformation: { amount: 99 },
    } }), "refund-id", "provider-id", "EXECUTED")).rejects.toThrow(/do not match/)
    expect(db.query).toHaveBeenCalledTimes(1)
  })
})
