import { describe, expect, it } from "vitest"
import { parseScannedQr } from "./transferQr"

function emv(tag: string, value: string): string {
  return `${tag}${String(value.length).padStart(2, "0").slice(-2)}${value}`
}

function makeMerchantQr(
  gui: string,
  options: { amount?: string } = {},
): string {
  const merchantTemplate = [
    emv("00", gui),
    emv("01", "123456789012345"),
    emv("03", "STORE-001"),
  ].join("")
  const additionalData = emv("05", "INV-0001")
  return [
    emv("00", "01"),
    emv("26", merchantTemplate),
    emv("52", "0000"),
    emv("53", "608"),
    ...(options.amount ? [emv("54", options.amount)] : []),
    emv("58", "PH"),
    emv("59", "PayPulse TEST MERCHANT"),
    emv("60", "MANILA"),
    emv("62", additionalData),
  ].join("")
}

describe("parseScannedQr QRPH merchant codes", () => {
  it("recognizes a standard P2M GUI", () => {
    const result = parseScannedQr(makeMerchantQr("com.p2mqrpay"))

    expect(result?.type).toBe("p2m")
    if (result?.type !== "p2m") return
    expect(result.merchant).toMatchObject({
      merchantName: "PayPulse TEST MERCHANT",
      merchantId: "123456789012345",
      currency: "PHP",
      city: "MANILA",
      reference: "INV-0001",
    })
  })

  it("recognizes additional QRPH merchant namespaces", () => {
    const result = parseScannedQr(
      makeMerchantQr("ph.ppmi.p2m.v1", { amount: "2500.00" }),
    )

    expect(result?.type).toBe("p2m")
    if (result?.type !== "p2m") return
    expect(result.merchant.amount).toBe(2500)
  })

  it("recognizes QRPH merchant codes without a P2M suffix", () => {
    const result = parseScannedQr(makeMerchantQr("com.qrph"))

    expect(result?.type).toBe("p2m")
  })

  it("keeps dynamic amount optional", () => {
    const result = parseScannedQr(makeMerchantQr("com.qrph.p2m"))

    expect(result?.type).toBe("p2m")
    if (result?.type !== "p2m") return
    expect(result.merchant.amount).toBeUndefined()
  })

  it("keeps the SwiftPay payment fields of a QRPH P2M code", () => {
    const qr =
      "00020101021228720011ph.ppmi.p2m0111PPBIPHM2XXX0315GP5A9D7B2CE0008041276293518420605030105204739353036085406500.005802PH5911EliteHarbor6007Marilao62480011ph.ppmi.p2m0522PeppermintDep2077764440803***88710012ph.ppmi.qrph015120260227PBIP2MPRODDEPLOYMENT|2026-12-03 23:34:12|1263044CF3"
    const result = parseScannedQr(qr)

    expect(result?.type).toBe("p2m")
    if (result?.type !== "p2m") return
    expect(result.merchant).toMatchObject({
      merchantName: "EliteHarbor",
      merchantId: "GP5A9D7B2CE0008",
      amount: 500,
      city: "Marilao",
      payment: {
        institutionCode: "PPBIPHM2XXX",
        merchantId: "GP5A9D7B2CE0008",
        merchantCreditAccountNumber: "762935184206",
        proxyNotifyFlag: "010",
        merchantCategoryCode: "7393",
        referenceLabel: "PeppermintDep207776444",
      },
    })
    expect(result.merchant.payment?.additionalAcquirerInformation).toContain(
      "PBIP2MPRODDEPLOYMENT",
    )
    expect(result.merchant.unsupportedReason).toBeUndefined()
  })
})
