import { describe, expect, it } from "vitest"
import { createHmac } from "node:crypto"
import {
  disbursementReplayMatches,
  disbursementRequestFingerprint,
} from "./disbursement-idempotency.js"

const existingTransfer = {
  amount: "125.50",
  channel: "INSTAPAY",
  institution_code: "BANK",
  recipient_account_number: "1234567890",
  recipient_name: "Merchant Name",
  remarks: "Invoice 12",
  refund_payment_id: null,
}

const request = {
  amount: 125.5,
  channel: "INSTAPAY",
  institutionCode: "BANK",
  accountNumber: "1234567890",
  fullName: "Merchant Name",
  remarks: "Invoice 12",
  refundPaymentId: "",
}

describe("disbursement idempotency replay", () => {
  it("generates stable fingerprints for regular, refund and merchant payments", () => {
    const fields = { ...request, merchantEmail: "merchant@example.test" }
    const expected = createHmac("sha256", "test-secret")
      .update(JSON.stringify([
        fields.merchantEmail, "125.50", "INSTAPAY", "BANK",
        "1234567890", "merchant name", "Invoice 12",
      ]))
      .digest("hex")
    const fingerprint = disbursementRequestFingerprint("test-secret", fields)
    expect(fingerprint).toBe(expected)
    expect(disbursementRequestFingerprint("test-secret", {
      ...fields, refundPaymentId: "payment-1",
    })).not.toBe(fingerprint)
    expect(disbursementRequestFingerprint("test-secret", {
      ...fields, merchantInformation: { merchantId: "merchant-1" },
    })).not.toBe(fingerprint)
  })

  it("matches the stored transfer details", () => {
    expect(disbursementReplayMatches(existingTransfer, request)).toBe(true)
  })

  it.each([
    ["amount", { amount: 125.51 }],
    ["channel", { channel: "PESONET" }],
    ["institution", { institutionCode: "OTHER_BANK" }],
    ["account", { accountNumber: "0987654321" }],
    ["recipient", { fullName: "Another Recipient" }],
    ["remarks", { remarks: "Different invoice" }],
    ["refund target", { refundPaymentId: "payment-2" }],
  ])("rejects a replay with changed %s", (_field, changed) => {
    expect(
      disbursementReplayMatches(existingTransfer, { ...request, ...changed }),
    ).toBe(false)
  })

  it("compares merchant payment information", () => {
    const merchantInformation = { merchantId: "M1", institutionCode: "BANK" }
    const stored = {
      ...existingTransfer,
      merchant_information: merchantInformation,
    }
    const merchantRequest = { ...request, merchantInformation }
    expect(disbursementReplayMatches(stored, merchantRequest)).toBe(true)
    expect(
      disbursementReplayMatches(stored, {
        ...merchantRequest,
        merchantInformation: { ...merchantInformation, merchantId: "M2" },
      }),
    ).toBe(false)
    expect(disbursementReplayMatches(existingTransfer, merchantRequest)).toBe(
      false,
    )
  })
})
