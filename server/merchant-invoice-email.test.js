import { describe, expect, it } from "vitest"
import { createMerchantInvoiceEmail } from "./merchant-invoice-email.js"

const invoice = {
  contactPerson: "Alex Merchant",
  invoiceReference: "INV-2027-01-123",
  billingMonth: "2027-01",
  issuedDate: "2027-02-01",
  dueDate: "2027-02-15",
  collections: "1000.00",
  refunds: "100.00",
  adjustments: "-10.00",
  carryForward: "-20.00",
  amountDue: "4.35",
  portalUrl: "https://merchant.example.test/",
}

describe("merchant invoice email", () => {
  it("includes the billing details and directs the merchant to approve payment", () => {
    const email = createMerchantInvoiceEmail(invoice)
    expect(email.subject).toContain(invoice.invoiceReference)
    expect(email.text).toContain("Billing month: 2027-01 (Asia/Manila)")
    expect(email.text).toContain("Payment due: 2027-02-15")
    expect(email.text).toContain("Refunds: PHP 100.00")
    expect(email.text).toContain("Adjustments: PHP -10.00")
    expect(email.text).toContain("Amount due: PHP 4.35")
    expect(email.text).toContain("explicitly approve payment")
    expect(email.html).toContain("https://merchant.example.test/")
  })

  it("says that zero statements require no payment and escapes HTML", () => {
    const email = createMerchantInvoiceEmail({
      ...invoice,
      contactPerson: "<Merchant>",
      amountDue: "0.00",
    })
    expect(email.text).toContain("No payment is required")
    expect(email.html).toContain("&lt;Merchant&gt;")
    expect(email.html).not.toContain("<Merchant>")
  })

  it("rejects unsafe URLs, invalid references, and invalid amounts", () => {
    for (const changes of [
      { portalUrl: "javascript:alert(1)" },
      { portalUrl: "https://user:pass@example.test/" },
      { invoiceReference: "invoice\nBcc: other" },
      { collections: "-1.00" },
      { amountDue: "-0.01" },
    ]) {
      expect(() => createMerchantInvoiceEmail({ ...invoice, ...changes })).toThrow()
    }
  })
})
