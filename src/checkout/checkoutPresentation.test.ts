import { describe, expect, it } from "vitest"
import {
  formatCheckoutAmount,
  getCheckoutInstructions,
  getCheckoutStatusPresentation,
  getSafeBrandColor,
  getSafeLogoUrl,
  isInactiveCheckoutStatus,
  isPaidCheckoutStatus,
  isTerminalCheckoutStatus,
} from "./checkoutPresentation"
import { getSurveyOptInOptions } from "./googleCustomerReviews"

const presentation = (status: string, statusCheckUnavailable = false) => {
  const { label, className } = getCheckoutStatusPresentation({
    status,
    statusCheckUnavailable,
  })
  return { label, className }
}

describe("checkout status rules", () => {
  it.each([
    ["EXECUTED", "Payment received", "checkout-status-paid"],
    ["MANUALLY_PAID", "Payment confirmed by the merchant", "checkout-status-paid"],
    ["EXPIRED", "This checkout has expired", "checkout-status-terminal"],
    ["CANCELED", "Payment was not completed", "checkout-status-terminal"],
    ["REJECTED", "Payment was not completed", "checkout-status-terminal"],
    ["PENDING", "Waiting for payment", "checkout-status-pending"],
  ])("presents %s", (status, label, className) => {
    expect(presentation(status)).toEqual({ label, className })
  })

  it("prefers final states over a status outage", () => {
    expect(presentation("EXECUTED", true).label).toBe("Payment received")
    expect(presentation("EXPIRED", true).label).toBe("This checkout has expired")
  })

  it("warns about a status outage for open checkouts", () => {
    expect(presentation("PENDING", true)).toEqual({
      label: "Payment status is temporarily unavailable",
      className: "checkout-status-warning",
    })
  })

  it("classifies paid, inactive and terminal statuses", () => {
    expect(["EXECUTED", "MANUALLY_PAID"].every(isPaidCheckoutStatus)).toBe(true)
    expect(isPaidCheckoutStatus("PAID")).toBe(false)
    expect(["CANCELED", "REJECTED"].every(isInactiveCheckoutStatus)).toBe(true)
    expect(
      ["EXECUTED", "MANUALLY_PAID", "CANCELED", "REJECTED", "EXPIRED"].every(
        isTerminalCheckoutStatus,
      ),
    ).toBe(true)
    expect(isTerminalCheckoutStatus("PENDING")).toBe(false)
    expect(isTerminalCheckoutStatus("executed")).toBe(false)
  })
})

describe("checkout content", () => {
  it("formats amounts with two decimals and grouping", () => {
    expect(formatCheckoutAmount({ amount: 125, currency: "PHP" })).toBe("PHP 125.00")
    expect(formatCheckoutAmount({ amount: 1234567.5, currency: "PHP" })).toBe(
      "PHP 1,234,567.50",
    )
  })

  it("splits merchant instructions on any newline style", () => {
    expect(
      getCheckoutInstructions({ checkoutInstructions: "One.\r\nTwo.\nThree." }),
    ).toEqual(["One.", "Two.", "Three."])
  })

  it("falls back to institution-specific or generic default instructions", () => {
    expect(getCheckoutInstructions({ institutionName: "Test Bank" })).toEqual([
      "Open your Test Bank or supported banking app.",
      "Open your Test Bank QR scanner and scan the code above.",
      "Confirm the PHP amount before completing payment.",
    ])
    expect(getCheckoutInstructions({ checkoutInstructions: "" })[0]).toBe(
      "Open your bank or supported banking app.",
    )
  })

  it("accepts only six-digit hex brand colors and HTTPS logos", () => {
    expect(getSafeBrandColor("#12AB34")).toBe("#12AB34")
    for (const color of ["#123", "red", "#12AB34; x", "", null, undefined]) {
      expect(getSafeBrandColor(color)).toBeUndefined()
    }
    expect(getSafeLogoUrl("https://cdn.example/logo.png")).toBe(
      "https://cdn.example/logo.png",
    )
    for (const url of ["http://cdn.example/logo.png", "javascript:x", "", null]) {
      expect(getSafeLogoUrl(url)).toBeUndefined()
    }
  })
})

describe("Google Customer Reviews opt-in", () => {
  const paid = {
    status: "EXECUTED",
    customerEmail: "buyer@example.com",
    estimatedDeliveryDate: "2026-12-10",
    referenceNo: "DRP-1",
  }

  it("builds opt-in options for paid checkouts with complete details", () => {
    expect(getSurveyOptInOptions(paid)).toEqual({
      merchant_id: 5899979224,
      order_id: "DRP-1",
      email: "buyer@example.com",
      delivery_country: "PH",
      estimated_delivery_date: "2026-12-10",
    })
    expect(getSurveyOptInOptions({ ...paid, status: "MANUALLY_PAID" })).not.toBeNull()
  })

  it("skips unpaid or incomplete checkouts", () => {
    expect(getSurveyOptInOptions(null)).toBeNull()
    expect(getSurveyOptInOptions({ ...paid, status: "PENDING" })).toBeNull()
    expect(getSurveyOptInOptions({ ...paid, customerEmail: null })).toBeNull()
    expect(getSurveyOptInOptions({ ...paid, estimatedDeliveryDate: "" })).toBeNull()
    expect(getSurveyOptInOptions({ ...paid, referenceNo: "" })).toBeNull()
  })
})
