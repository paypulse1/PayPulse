import { useEffect, useMemo, useState, type ReactNode } from "react"
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coins,
  Search,
  WalletCards,
} from "lucide-react"
import { Button } from "./AppPrimitives"
import { TransactionRow } from "./MerchantDashboardPrimitives"
import {
  getMerchantActivityPage,
  getPaymentEnvironment,
  type DashboardData,
  type Transaction,
} from "./lib/swiftpay"
import ScreenTitle from "./ScreenTitle"
import useBalanceVisibility from "./useBalanceVisibility"
import MerchantFeeInvoices from "./MerchantFeeInvoices"

const WALLET_ACTIVITY_FILTERS = [
  "All activity",
  "Money in",
  "Money out",
  "Completed",
  "Pending",
  "Failed",
]

type WalletBalancePanelProps = {
  data: DashboardData
  balanceVisible: boolean
  onToggleBalanceVisibility: () => void
  onWithdraw: () => void
}

type WalletFloatingBalanceCardProps = {
  data: DashboardData
  balanceVisible: boolean
  refreshVersion: number
}

export default function WalletScreen({
  data,
  refreshVersion,
  onWithdraw,
  onTransaction,
  onExportActivity,
  subscreen,
  onOpenSubscreen,
  onCloseSubscreen,
  renderBalancePanel,
  renderUsdtWallet,
  renderUnsettledBalanceCard,
  merchantEmail,
  biometricEnabled,
  onInvoicePaid,
}: {
  data: DashboardData
  refreshVersion: number
  onWithdraw: () => void
  merchantEmail: string
  biometricEnabled: boolean
  onInvoicePaid: () => void
  onTransaction: (transaction: Transaction) => void
  onExportActivity: (fromDate: string, toDate: string) => void
  subscreen: "overview" | "usdt" | "unsettled-balance"
  onOpenSubscreen: (subscreen: "usdt" | "unsettled-balance") => void
  onCloseSubscreen: () => void
  renderBalancePanel: (props: WalletBalancePanelProps) => ReactNode
  renderUsdtWallet: (refreshVersion: number) => ReactNode
  renderUnsettledBalanceCard: (
    props: WalletFloatingBalanceCardProps,
  ) => ReactNode
}) {
  const [filter, setFilter] = useState("All activity")
  const [query, setQuery] = useState("")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")
  const [activity, setActivity] = useState(data.transactions)
  const [activityHasMore, setActivityHasMore] = useState(
    data.transactions.length === 50,
  )
  const [activityLoading, setActivityLoading] = useState(false)
  const [activityError, setActivityError] = useState("")
  const { balanceVisible, toggleBalanceVisibility } = useBalanceVisibility()

  useEffect(() => {
    if (!fromDate && !toDate) {
      setActivity(data.transactions)
      setActivityHasMore(data.transactions.length === 50)
      setActivityError("")
      setActivityLoading(false)
      return
    }

    let active = true
    setActivityLoading(true)
    setActivityError("")
    getMerchantActivityPage({
      limit: 50,
      offset: 0,
      from: fromDate,
      to: toDate,
    })
      .then((page) => {
        if (!active) return
        setActivity(page)
        setActivityHasMore(page.length === 50)
      })
      .catch((loadError) => {
        if (active)
          setActivityError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load wallet activity.",
          )
      })
      .finally(() => {
        if (active) setActivityLoading(false)
      })
    return () => {
      active = false
    }
  }, [fromDate, toDate, data.transactions])

  async function loadMoreActivity() {
    setActivityLoading(true)
    setActivityError("")
    try {
      const page = await getMerchantActivityPage({
        limit: 50,
        offset: activity.length,
        from: fromDate,
        to: toDate,
      })
      setActivity((current) => [...current, ...page])
      setActivityHasMore(page.length === 50)
    } catch (loadError) {
      setActivityError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load more wallet activity.",
      )
    } finally {
      setActivityLoading(false)
    }
  }

  const transactions = useMemo(
    () =>
      activity.filter((item) => {
        const matchesFilter =
          filter === "All activity" ||
          (filter === "Money in" &&
            (item.walletAmount ?? item.numericAmount) > 0) ||
          (filter === "Money out" &&
            (item.walletAmount ?? item.numericAmount) < 0) ||
          item.status === filter
        const matchesQuery =
          `${item.reference} ${item.customer} ${item.description}`
            .toLowerCase()
            .includes(query.toLowerCase())
        return matchesFilter && matchesQuery
      }),
    [activity, filter, query],
  )

  if (subscreen === "usdt") {
    return (
      <section className="wallet-page wallet-usdt-page">
        <Button
          variant="quiet"
          icon={<ChevronLeft size={17} />}
          onClick={onCloseSubscreen}
        >
          Back to Wallet
        </Button>
        <ScreenTitle
          className="wallet-subpage-heading crypto-wallet-page-heading"
          eyebrow="TRON · TRC20"
          title="USDT wallet"
          level="h2"
          description="View your balance, receive USDT, and manage transfer requests."
        />
        {renderUsdtWallet(refreshVersion)}
      </section>
    )
  }

  if (subscreen === "unsettled-balance") {
    return (
      <section className="wallet-page wallet-unsettled-page">
        <Button
          variant="quiet"
          icon={<ChevronLeft size={17} />}
          onClick={onCloseSubscreen}
        >
          Back to Wallet
        </Button>
        <ScreenTitle
          className="wallet-subpage-heading"
          eyebrow="WALLET"
          title="Unsettled Funds"
          level="h2"
          description="Track your Alipay+ collection threshold for transferring unsettled funds to your live PayPulse PHP wallet."
        />
        {renderUnsettledBalanceCard({ data, balanceVisible, refreshVersion })}
      </section>
    )
  }

  return (
    <section className="wallet-page">
      {renderBalancePanel({
        data,
        balanceVisible,
        onToggleBalanceVisibility: toggleBalanceVisibility,
        onWithdraw,
      })}
      <AdditionalWalletCards onOpenSubscreen={onOpenSubscreen} />
      {import.meta.env.VITE_ENABLE_MERCHANT_INVOICES === "true" && getPaymentEnvironment() === "sandbox" && (
        <MerchantFeeInvoices merchantEmail={merchantEmail} biometricEnabled={biometricEnabled}
          refreshVersion={refreshVersion} onPaid={onInvoicePaid} />
      )}
      <WalletActivitySection
        transactions={transactions}
        totalTransactions={activity.length}
        filter={filter}
        query={query}
        fromDate={fromDate}
        toDate={toDate}
        hasMore={activityHasMore}
        loadingMore={activityLoading}
        activityError={activityError}
        onExport={onExportActivity}
        onFilterChange={setFilter}
        onQueryChange={setQuery}
        onDateChange={(key, value) => {
          if (key === "from") setFromDate(value)
          else setToDate(value)
        }}
        onLoadMore={() => void loadMoreActivity()}
        onTransaction={onTransaction}
      />
    </section>
  )
}

function AdditionalWalletCards({
  onOpenSubscreen,
}: {
  onOpenSubscreen: (subscreen: "usdt" | "unsettled-balance") => void
}) {
  const actions = [
    {
      label: "Unsettled funds",
      description: "View balance and request payout",
      icon: Clock3,
      actionLabel: "View funds",
      onClick: () => onOpenSubscreen("unsettled-balance"),
      iconClassName: "",
    },
    {
      label: "USDT wallet",
      description: "Receive and transfer crypto",
      icon: Coins,
      actionLabel: "Open wallet",
      onClick: () => onOpenSubscreen("usdt"),
      iconClassName: "wallet-card-icon-crypto",
    },
  ]

  return (
    <section className="wallet-card-grid" aria-label="Other wallet cards">
      {actions.map(
        ({
          label,
          description,
          icon: Icon,
          actionLabel,
          onClick,
          iconClassName,
        }) => (
          <article
            key={label}
            className="wallet-card"
          >
            <header className="wallet-card-heading">
              <span className={`wallet-card-icon ${iconClassName}`}>
                <Icon size={19} aria-hidden="true" />
              </span>
              <strong>{label}</strong>
            </header>
            <p>{description}</p>
            <button
              type="button"
              className="wallet-card-action"
              onClick={onClick}
            >
              {actionLabel}
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </article>
        ),
      )}
    </section>
  )
}

function WalletActivitySection({
  transactions,
  totalTransactions,
  filter,
  query,
  fromDate,
  toDate,
  hasMore,
  loadingMore,
  activityError,
  onExport,
  onFilterChange,
  onQueryChange,
  onDateChange,
  onLoadMore,
  onTransaction,
}: {
  transactions: Transaction[]
  totalTransactions: number
  filter: string
  query: string
  fromDate: string
  toDate: string
  hasMore: boolean
  loadingMore: boolean
  activityError: string
  onExport: (fromDate: string, toDate: string) => void
  onFilterChange: (filter: string) => void
  onQueryChange: (query: string) => void
  onDateChange: (key: "from" | "to", value: string) => void
  onLoadMore: () => void
  onTransaction: (transaction: Transaction) => void
}) {
  return (
    <>
      <header className="wallet-activity-heading">
        <div>
          <span className="eyebrow">MERCHANT ACTIVITY</span>
          <h2>Wallet activity</h2>
        </div>
        <span>{transactions.length} shown</span>
        <button
          type="button"
          className="text-button"
          onClick={() => onExport(fromDate, toDate)}
        >
          Export date-range CSV
        </button>
      </header>
      <label className="activity-search">
        <Search size={16} />
        <input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search description or reference"
          aria-label="Search wallet activity"
        />
      </label>
      <div className="wallet-date-filters" aria-label="Filter activity by date">
        <label>
          <span>From</span>
          <input
            type="date"
            value={fromDate}
            max={toDate || undefined}
            onChange={(event) => onDateChange("from", event.target.value)}
          />
        </label>
        <label>
          <span>To</span>
          <input
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(event) => onDateChange("to", event.target.value)}
          />
        </label>
      </div>
      <div className="filter-row">
        {WALLET_ACTIVITY_FILTERS.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={filter === item}
            className={filter === item ? "active" : ""}
            onClick={() => onFilterChange(item)}
          >
            {item}
          </button>
        ))}
      </div>
      <div className="transaction-list full-list">
        {transactions.length > 0 ? (
          transactions.map((transaction) => (
            <TransactionRow
              key={transaction.id}
              transaction={transaction}
              onClick={() => onTransaction(transaction)}
            />
          ))
        ) : (
          <div className="wallet-empty-state">
            <WalletCards size={23} />
            <strong>
              {totalTransactions
                ? "No matching activity"
                : "No wallet activity yet"}
            </strong>
            <p>
              {totalTransactions
                ? "Try a different filter or search term."
                : "Incoming payments and outgoing transfers will appear here."}
            </p>
          </div>
        )}
      </div>
      {activityError && (
        <p className="inline-error" role="alert">
          {activityError}
        </p>
      )}
      {hasMore && (
        <Button variant="secondary" disabled={loadingMore} onClick={onLoadMore}>
          {loadingMore ? "Loading…" : "Load more activity"}
        </Button>
      )}
    </>
  )
}
