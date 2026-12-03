import { describe, expect, it } from "vitest"
import {
  calculateMerchantInvoice,
  merchantBillingMonth,
} from "./merchant-invoice.js"

describe("merchant invoice calculations", () => {
  it("calculates 0.5 percent of the monthly net and rounds once", () => {
    expect(
      calculateMerchantInvoice({
        collections: "1000.01",
        refunds: "200.00",
      }),
    ).toEqual({
      netCollections: "800.01",
      carryForward: "0.00",
      amountDue: "4.00",
    })
    expect(
      calculateMerchantInvoice({ collections: "1.00", refunds: "0.00" })
        .amountDue,
    ).toBe("0.01")
  })

  it("carries a negative net forward to offset later collections", () => {
    const first = calculateMerchantInvoice({
      collections: "0.00",
      refunds: "100.00",
    })
    expect(first).toEqual({
      netCollections: "-100.00",
      carryForward: "-100.00",
      amountDue: "0.00",
    })
    expect(
      calculateMerchantInvoice({
        collections: "150.00",
        refunds: "0.00",
        carryForward: first.carryForward,
        adjustments: "-10.00",
      }),
    ).toEqual({
      netCollections: "40.00",
      carryForward: "0.00",
      amountDue: "0.20",
    })
  })

  it("produces a zero statement and rejects invalid inputs", () => {
    expect(
      calculateMerchantInvoice({ collections: "0.00", refunds: "0.00" }),
    ).toEqual({
      netCollections: "0.00",
      carryForward: "0.00",
      amountDue: "0.00",
    })
    expect(() =>
      calculateMerchantInvoice({ collections: "-1.00", refunds: "0.00" }),
    ).toThrow(/invalid/)
    expect(() =>
      calculateMerchantInvoice({
        collections: "0.00",
        refunds: "0.00",
        carryForward: "1.00",
      }),
    ).toThrow(/invalid/)
    expect(() =>
      calculateMerchantInvoice({ collections: "0.001", refunds: "0.00" }),
    ).toThrow()
  })
})

describe("merchant billing month", () => {
  it("uses the Asia/Manila calendar at the month boundary", () => {
    expect(merchantBillingMonth("2026-12-31T15:59:59.999Z")).toBe("2026-12")
    expect(merchantBillingMonth("2026-12-31T16:00:00.000Z")).toBe("2027-01")
  })

  it("rejects invalid timestamps", () => {
    expect(() => merchantBillingMonth("not a timestamp")).toThrow(/invalid/)
  })
})
