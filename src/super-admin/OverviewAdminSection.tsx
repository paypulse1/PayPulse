import {
  ArrowUpRight,
  Banknote,
  Building2,
  Clock3,
  Coins,
  Power,
  ShieldCheck,
  WalletCards,
} from "lucide-react"
import type { AdminMerchantAccount, AdminSettings } from "../lib/swiftpay"

type OverviewDestination = "payments" | "kyb" | "requests" | "audit" | "merchants"

type OverviewAdminSectionProps = {
  settings: AdminSettings
  merchants: AdminMerchantAccount[]
  activeMerchantCount: number
  totalLedgerBalance: number
  pendingTransferCount: number
  pendingCryptoWithdrawalCount: number
  reservedTransferBalance: number
  pendingPaymentCount: number
  pendingKybCount: number
  auditEventCount: number
  availablePages: readonly string[]
  onNavigate: (page: OverviewDestination) => void
  maintenanceMode: boolean
  canManageMaintenance: boolean
  savingMaintenanceMode: boolean
  onToggleMaintenanceMode: () => void
}

function formatPhpAmount(amount: number) {
  return amount.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export default function OverviewAdminSection({
  settings,
  merchants,
  activeMerchantCount,
  totalLedgerBalance,
  pendingTransferCount,
  pendingCryptoWithdrawalCount,
  reservedTransferBalance,
  pendingPaymentCount,
  pendingKybCount,
  auditEventCount,
  availablePages,
  onNavigate,
  maintenanceMode,
  canManageMaintenance,
  savingMaintenanceMode,
  onToggleMaintenanceMode,
}: OverviewAdminSectionProps) {
  const canNavigate = (page: OverviewDestination) => availablePages.includes(page)
  const queue = [
    {
      page: "payments" as const,
      label: "Payments to review",
      detail: "Verify incoming QRPH payments",
      count: pendingPaymentCount,
    },
    {
      page: "requests" as const,
      label: "Withdrawal requests",
      detail: `${pendingTransferCount} bank · ${pendingCryptoWithdrawalCount} USDT`,
      count: pendingTransferCount + pendingCryptoWithdrawalCount,
    },
    {
      page: "kyb" as const,
      label: "KYB applications",
      detail: "Pending or in review",
      count: pendingKybCount,
    },
  ].filter((item) => canNavigate(item.page))

  return (
    <div className="admin-overview">
      <section className="admin-overview-intro" aria-label="Workspace status">
        <div>
          <span className="admin-overview-kicker"><span /> OPERATIONS WORKSPACE</span>
          <h2>Your operations, at a glance.</h2>
          <p>Monitor balances and pick up the work that needs your attention.</p>
        </div>
        <div className="admin-overview-status">
          <ShieldCheck size={18} />
          <span>Merchant workspace<strong>{maintenanceMode ? "Maintenance on" : "Maintenance off"}</strong></span>
        </div>
      </section>

      <section className="admin-overview-metrics" aria-label="Operations summary">
        <article className="admin-metric">
          <div className="admin-metric-top"><span>Merchant accounts</span><Building2 size={18} /></div>
          <strong>{merchants.length}</strong>
          <small>{activeMerchantCount} active · {merchants.length - activeMerchantCount} disabled</small>
        </article>
        <article className="admin-metric">
          <div className="admin-metric-top"><span>Floating balance</span><WalletCards size={18} /></div>
          <strong>₱{formatPhpAmount(totalLedgerBalance)}</strong>
          <small>Before pending reservations · PHP</small>
        </article>
        <article className="admin-metric">
          <div className="admin-metric-top"><span>Available floating balance</span><Banknote size={18} /></div>
          <strong>₱{formatPhpAmount(Math.max(totalLedgerBalance - reservedTransferBalance, 0))}</strong>
          <small>After pending transfer reservations · PHP</small>
        </article>
        <article className="admin-metric">
          <div className="admin-metric-top"><span>Platform fee wallet</span><Coins size={18} /></div>
          <strong>₱{formatPhpAmount(settings.superAdminFeeWallet)}</strong>
          <small>Recorded collection and transfer fees</small>
        </article>
      </section>

      <div className="admin-overview-columns">
        <div className="admin-overview-primary">
          {queue.length > 0 && (
            <section className="admin-overview-panel">
              <div className="admin-overview-panel-heading">
                <div><span className="admin-overview-label">PRIORITIES</span><h2>Review queue</h2><p>Pending work across your workspace.</p></div>
                <span className="admin-overview-heading-icon"><Clock3 size={18} /></span>
              </div>
              <div className="admin-overview-queue">
                {queue.map((item) => (
                  <button type="button" key={item.page} onClick={() => onNavigate(item.page)}>
                    <span className="admin-overview-count">{item.count}</span>
                    <span className="admin-overview-queue-copy"><strong>{item.label}</strong><small>{item.detail}</small></span>
                    <ArrowUpRight size={17} />
                  </button>
                ))}
              </div>
              {canNavigate("audit") && (
                <button className="admin-overview-link" type="button" onClick={() => onNavigate("audit")}>
                  View audit history <span>{auditEventCount} events</span><ArrowUpRight size={15} />
                </button>
              )}
            </section>
          )}
          <section className="admin-overview-panel">
            <div className="admin-overview-panel-heading">
              <div><span className="admin-overview-label">ACCOUNTS</span><h2>Merchant access</h2><p>Recently added accounts and their current access status.</p></div>
              {canNavigate("merchants") && <button className="admin-overview-link" type="button" onClick={() => onNavigate("merchants")}>View all <ArrowUpRight size={15} /></button>}
            </div>
            <div className="admin-overview-accounts">
              {merchants.slice(0, 5).map((account) => (
                <div className="admin-overview-account" key={account.email}>
                  <span className="admin-overview-avatar" aria-hidden="true">{account.email.charAt(0).toUpperCase()}</span>
                  <div><strong>{account.email}</strong><small>Added {new Date(account.createdAt).toLocaleDateString()}</small></div>
                  <span className={`admin-status-pill ${account.active ? "active" : "disabled"}`}>{account.active ? "Active" : "Disabled"}</span>
                </div>
              ))}
              {merchants.length === 0 && <p className="admin-empty">No merchant accounts yet.</p>}
            </div>
          </section>
        </div>
        <div className="admin-overview-secondary">
          <section className="admin-overview-panel">
            <div className="admin-overview-panel-heading">
              <div><span className="admin-overview-label">CONTROLS</span><h2>Merchant maintenance</h2></div>
              <span className={`admin-status-pill ${maintenanceMode ? "disabled" : "active"}`}>{maintenanceMode ? "On" : "Off"}</span>
            </div>
            <p className="admin-overview-description">Temporarily replace merchant workspace pages with the maintenance screen. Checkout, customer, and admin pages stay available.</p>
            {canManageMaintenance ? (
              <button className={`button ${maintenanceMode ? "button-secondary" : "button-primary"}`} type="button" aria-pressed={maintenanceMode} disabled={savingMaintenanceMode} onClick={onToggleMaintenanceMode}>
                <Power size={15} /> {savingMaintenanceMode ? "Updating…" : maintenanceMode ? "Turn maintenance off" : "Turn maintenance on"}
              </button>
            ) : <p className="admin-empty">Only a super admin can change this setting.</p>}
          </section>
          <section className="admin-overview-panel">
            <div className="admin-overview-panel-heading"><div><span className="admin-overview-label">CONFIGURATION</span><h2>Collection setup</h2></div></div>
            <div className="admin-overview-detail"><span>Collection rate</span><strong>{settings.krwToPhpRate ? `${settings.krwToPhpRate.toLocaleString("en-PH")} PHP` : "Automatic"}</strong><small>{settings.krwToPhpRate ? "KRW → PHP manual override" : "Live reference rate"}</small></div>
            <div className="admin-overview-detail"><span>USDT collection</span><strong>{settings.usdtAddress ? "Configured" : "Not configured"}</strong><small>{settings.usdtNetwork || "No receiving network set"}</small></div>
          </section>
          <aside className="admin-overview-explainer"><ShieldCheck size={18} /><p>Successful collections credit merchants net of the collection fee. Successful bank transfers and floating-balance payout requests debit the requested amount plus the fixed transfer fee. Fees are recorded in the platform fee wallet; refunds are exempt.</p></aside>
        </div>
      </div>
    </div>
  )
}
