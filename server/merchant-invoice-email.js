import { createMerchantEmail } from "./merchant-email-format.js"
import { formatMinorUnits, parseMinorUnits } from "./money.js"

export function createMerchantInvoiceEmail({
  contactPerson,
  invoiceReference,
  billingMonth,
  issuedDate,
  dueDate,
  collections,
  refunds,
  adjustments,
  carryForward,
  amountDue,
  portalUrl,
  overdue = false,
}) {
  if (
    typeof contactPerson !== "string" ||
    !contactPerson.trim() ||
    typeof invoiceReference !== "string" ||
    !/^[A-Za-z0-9-]{1,80}$/.test(invoiceReference) ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(issuedDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)
  ) {
    throw new Error("The merchant invoice email details are invalid.")
  }
  let url
  try {
    url = new URL(portalUrl)
  } catch {
    throw new Error("The merchant portal URL is invalid.")
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("The merchant portal URL is invalid.")
  }
  const gross = parseMinorUnits(collections)
  const refunded = parseMinorUnits(refunds)
  const adjustment = parseMinorUnits(adjustments)
  const carried = parseMinorUnits(carryForward)
  const due = parseMinorUnits(amountDue)
  if (gross < 0n || refunded < 0n || carried > 0n || due < 0n) {
    throw new Error("The merchant invoice email amounts are invalid.")
  }
  const money = (amount) => `PHP ${formatMinorUnits(amount)}`
  return createMerchantEmail({
    subject: `PayPulse ${overdue ? "overdue " : ""}collection fee statement ${invoiceReference}`,
    title: overdue ? "Overdue collection fee statement" : "Monthly collection fee statement",
    preheader: overdue
      ? `Your ${billingMonth} collection fee statement is overdue.`
      : `Your ${billingMonth} collection fee statement is available.`,
    greeting: contactPerson.trim(),
    paragraphs: [
      `Statement reference: ${invoiceReference}. Billing month: ${billingMonth} (Asia/Manila).`,
      `Issued: ${issuedDate}. Payment due: ${dueDate}.`,
      `Collections: ${money(gross)}. Refunds: ${money(refunded)}. Adjustments: ${money(adjustment)}. Previous negative balance carried forward: ${money(carried)}.`,
      `Amount due: ${money(due)}. The provider fee is 0.5% of eligible net collections, rounded once for the month.`,
      due > 0n
        ? `${overdue ? "This statement is overdue. If you have already paid, please disregard this reminder. " : ""}Sign in to PayPulse to review this statement and explicitly approve payment from your merchant wallet.`
        : "No payment is required for this statement.",
    ],
    action: { label: "Open merchant portal", url: url.toString() },
    footerNotes: [
      "PayPulse will never ask you to disclose your MPIN or verification code by email.",
    ],
  })
}
