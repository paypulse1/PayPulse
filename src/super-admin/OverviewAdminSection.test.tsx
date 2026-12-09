import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import OverviewAdminSection from "./OverviewAdminSection"
import type { AdminSettings } from "../lib/swiftpay"

const settings: AdminSettings = {
  krwToPhpRate: null,
  usdtAddress: "",
  usdtNetwork: "",
  collectionFeePercent: 0,
  transferFeeFixed: 0,
  instapayEnabled: true,
  pesonetEnabled: true,
  agreementProviderName: "PayPulse",
  agreementProviderAddress: "",
  agreementProviderRegistration: "",
  agreementActivationFee: 5000,
  superAdminFeeWallet: 50,
}

const props = {
  settings,
  merchants: [],
  activeMerchantCount: 0,
  totalLedgerBalance: 1000,
  pendingTransferCount: 2,
  pendingCryptoWithdrawalCount: 1,
  reservedTransferBalance: 250,
  pendingPaymentCount: 4,
  pendingKybCount: 3,
  auditEventCount: 5,
  onNavigate: vi.fn(),
  maintenanceMode: false,
  canManageMaintenance: true,
  savingMaintenanceMode: false,
  onToggleMaintenanceMode: vi.fn(),
}

describe("operations overview", () => {
  it("shows operational totals, review queues, and maintenance controls", () => {
    const html = renderToStaticMarkup(
      <OverviewAdminSection {...props} availablePages={["payments", "requests", "kyb", "audit", "merchants"]} />,
    )
    expect(html).toContain("750.00")
    expect(html).toContain("2 bank · 1 USDT")
    expect(html).toContain("Payments to review")
    expect(html).toContain("KYB applications")
    expect(html).toContain("Turn maintenance on")
    expect(html).toContain("5 events")
  })

  it("does not offer shortcuts or maintenance controls unavailable to the role", () => {
    const html = renderToStaticMarkup(
      <OverviewAdminSection {...props} availablePages={["kyb", "audit"]} canManageMaintenance={false} />,
    )
    expect(html).toContain("KYB applications")
    expect(html).not.toContain("Payments to review")
    expect(html).not.toContain("Withdrawal requests")
    expect(html).not.toContain("Turn maintenance on")
    expect(html).not.toContain("View all")
  })
})
