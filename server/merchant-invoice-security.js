import { randomUUID } from "node:crypto"
import { SignJWT, jwtVerify } from "jose"
import { formatMinorUnits, parseMinorUnits } from "./money.js"

function normalizedPayment({ merchantEmail, invoiceId, amount, idempotencyKey }) {
  if (typeof merchantEmail !== "string" || !merchantEmail ||
      typeof invoiceId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(invoiceId) ||
      typeof idempotencyKey !== "string" ||
      !/^[a-zA-Z0-9._:-]{16,100}$/.test(idempotencyKey)) {
    throw new Error("The invoice authorization details are invalid.")
  }
  const minor = parseMinorUnits(amount)
  if (minor <= 0n) throw new Error("The invoice authorization amount is invalid.")
  return { merchantEmail, invoiceId, amount: formatMinorUnits(minor), idempotencyKey }
}

export async function issueInvoiceStepUp(secret, details) {
  const normalized = normalizedPayment(details)
  return new SignJWT({
    purpose: "merchant_invoice_step_up",
    invoiceId: normalized.invoiceId,
    amount: normalized.amount,
    idempotencyKey: normalized.idempotencyKey,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(normalized.merchantEmail)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime("2m")
    .sign(secret)
}

export async function verifyInvoiceStepUp(secret, token, details) {
  const normalized = normalizedPayment(details)
  const { payload } = await jwtVerify(token, secret, {
    algorithms: ["HS256"],
    requiredClaims: ["sub", "jti", "iat", "exp"],
  })
  if (payload.purpose !== "merchant_invoice_step_up" ||
      payload.sub !== normalized.merchantEmail ||
      payload.invoiceId !== normalized.invoiceId ||
      payload.amount !== normalized.amount ||
      payload.idempotencyKey !== normalized.idempotencyKey ||
      typeof payload.jti !== "string" || !payload.jti ||
      !Number.isSafeInteger(payload.exp)) {
    throw new Error("The security confirmation does not match this invoice payment.")
  }
  return { jti: payload.jti, expiresAt: payload.exp }
}
