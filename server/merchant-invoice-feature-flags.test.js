import { describe, expect, it } from "vitest"
import { merchantInvoiceFeatureFlags } from "./merchant-invoice-feature-flags.js"

describe("merchant invoice production lock", () => {
  it("disables the API and worker in production even when configured on", () => {
    expect(merchantInvoiceFeatureFlags({
      SWIFTPAY_ENV: "production",
      MERCHANT_INVOICES_ENABLED: "true",
      MERCHANT_INVOICE_WORKER_ENABLED: "true",
    })).toEqual({ api: false, worker: false })
  })

  it("allows explicit sandbox opt-in and defaults to off", () => {
    expect(merchantInvoiceFeatureFlags({})).toEqual({ api: false, worker: false })
    expect(merchantInvoiceFeatureFlags({
      SWIFTPAY_ENV: "sandbox",
      MERCHANT_INVOICES_ENABLED: "true",
      MERCHANT_INVOICE_WORKER_ENABLED: "true",
    })).toEqual({ api: true, worker: true })
  })
})
