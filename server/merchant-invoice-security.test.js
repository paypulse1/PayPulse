import { randomUUID } from "node:crypto"
import { describe, expect, it } from "vitest"
import { SignJWT } from "jose"
import { issueInvoiceStepUp, verifyInvoiceStepUp } from "./merchant-invoice-security.js"

const secret = new TextEncoder().encode("test-only-secret-at-least-32-bytes-long")
const details = {
  merchantEmail: "merchant@example.test",
  invoiceId: randomUUID(),
  amount: "12.50",
  idempotencyKey: randomUUID(),
}

describe("invoice-specific step-up tokens", () => {
  it("binds the merchant, invoice, amount and idempotency key", async () => {
    const token = await issueInvoiceStepUp(secret, details)
    expect(await verifyInvoiceStepUp(secret, token, details)).toMatchObject({
      jti: expect.any(String),
      expiresAt: expect.any(Number),
    })
    for (const change of [
      { merchantEmail: "other@example.test" },
      { invoiceId: randomUUID() },
      { amount: "12.51" },
      { idempotencyKey: randomUUID() },
    ]) {
      await expect(verifyInvoiceStepUp(secret, token, { ...details, ...change })).rejects.toThrow()
    }
  })

  it("rejects expired tokens and other authorization purposes", async () => {
    const token = await new SignJWT({
      purpose: "transfer_step_up", invoiceId: details.invoiceId,
      amount: details.amount, idempotencyKey: details.idempotencyKey,
    }).setProtectedHeader({ alg: "HS256" }).setSubject(details.merchantEmail)
      .setJti(randomUUID()).setIssuedAt().setExpirationTime("2m").sign(secret)
    await expect(verifyInvoiceStepUp(secret, token, details)).rejects.toThrow(/does not match/)
    const expired = await new SignJWT({
      purpose: "merchant_invoice_step_up", invoiceId: details.invoiceId,
      amount: details.amount, idempotencyKey: details.idempotencyKey,
    }).setProtectedHeader({ alg: "HS256" }).setSubject(details.merchantEmail)
      .setJti(randomUUID()).setIssuedAt().setExpirationTime("0s").sign(secret)
    await expect(verifyInvoiceStepUp(secret, expired, details)).rejects.toThrow()
  })
})
