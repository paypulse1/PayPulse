import {
  formatMinorUnits,
  multiplyMinorUnitsByPercent,
  parseMinorUnits,
} from "./money.js"

const manilaMonthFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
})

export function merchantBillingMonth(timestamp) {
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) {
    throw new Error("The billing timestamp is invalid.")
  }
  const parts = manilaMonthFormatter.formatToParts(date)
  const year = parts.find((part) => part.type === "year")?.value
  const month = parts.find((part) => part.type === "month")?.value
  if (!year || !month) {
    throw new Error("The billing month could not be determined.")
  }
  return `${year}-${month}`
}

export function calculateMerchantInvoice({
  collections,
  refunds,
  adjustments = "0.00",
  carryForward = "0.00",
}) {
  const gross = parseMinorUnits(collections)
  const refunded = parseMinorUnits(refunds)
  const adjustment = parseMinorUnits(adjustments)
  const carried = parseMinorUnits(carryForward)
  if (gross < 0n || refunded < 0n || carried > 0n) {
    throw new Error("The merchant invoice amounts are invalid.")
  }

  const net = gross - refunded + adjustment + carried
  const billable = net > 0n ? net : 0n
  return {
    netCollections: formatMinorUnits(net),
    carryForward: formatMinorUnits(net < 0n ? net : 0n),
    amountDue: formatMinorUnits(multiplyMinorUnitsByPercent(billable, "0.5")),
  }
}
