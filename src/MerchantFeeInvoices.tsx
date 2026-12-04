import { useEffect, useState } from "react"
import { Button } from "./AppPrimitives"
import { readBiometricSecret } from "./lib/biometric"
import {
  authorizeMerchantInvoice,
  getMerchantFeeInvoices,
  payMerchantFeeInvoice,
  type MerchantFeeInvoice,
} from "./lib/swiftpay"

const dateFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", year: "numeric", month: "short", day: "numeric",
})

export default function MerchantFeeInvoices({
  merchantEmail, biometricEnabled, refreshVersion, onPaid,
}: {
  merchantEmail: string
  biometricEnabled: boolean
  refreshVersion: number
  onPaid: () => void
}) {
  const [invoices, setInvoices] = useState<MerchantFeeInvoice[]>([])
  const [selected, setSelected] = useState<MerchantFeeInvoice | null>(null)
  const [pin, setPin] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [receipt, setReceipt] = useState("")
  const [loading, setLoading] = useState(true)
  const [nextBefore, setNextBefore] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    getMerchantFeeInvoices().then((page) => {
      if (active) {
        setInvoices(page.items)
        setNextBefore(page.nextBefore)
        setError("")
      }
    }).catch((failure) => {
      if (active) setError(failure instanceof Error ? failure.message : "Could not load statements.")
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [refreshVersion])

  async function loadMore() {
    if (!nextBefore || loading) return
    setLoading(true)
    setError("")
    try {
      const page = await getMerchantFeeInvoices(nextBefore)
      setInvoices((items) => [...items, ...page.items])
      setNextBefore(page.nextBefore)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load more statements.")
    } finally {
      setLoading(false)
    }
  }

  async function pay(method: "pin" | "biometric") {
    if (!selected || busy) return
    setBusy(true)
    setError("")
    try {
      const authentication = method === "pin"
        ? { method: "pin" as const, pin }
        : { method: "biometric" as const, secret: await readBiometricSecret(merchantEmail, "invoice") }
      const { stepUpToken } = await authorizeMerchantInvoice(selected.id, authentication)
      const payment = await payMerchantFeeInvoice(selected.id, stepUpToken)
      setReceipt(`Payment recorded: ${payment.reference}, PHP ${payment.amount}.`)
      setSelected(null)
      setPin("")
      onPaid()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not pay this statement.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Collection fee statements" className="wallet-activity">
      <h2>Collection fee statements</h2>
      {loading && <p>Loading statements…</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}
      {receipt && <p role="status">{receipt}</p>}
      {!loading && !error && !invoices.length && <p>No statements are available.</p>}
      {invoices.map((invoice) => (
        <article key={invoice.id}>
          <h3>{invoice.billingMonth} · {invoice.reference}</h3>
          <p>Amount due: PHP {invoice.amountDue} · {invoice.status.replace(/_/g, " ")}</p>
          <p>Due {dateFormatter.format(new Date(invoice.dueAt))}</p>
          <details>
            <summary>Statement details</summary>
            <p>Collections: PHP {invoice.collections}; refunds: PHP {invoice.refunds};
              adjustments: PHP {invoice.adjustments}; previous carry: PHP {invoice.openingCarry}.</p>
            <p>Net collections: PHP {invoice.netCollections}; carry forward: PHP {invoice.closingCarry}.</p>
          </details>
          {(invoice.status === "unpaid" || invoice.status === "overdue") && (
            <Button disabled={busy} onClick={() => {
              setSelected(invoice)
              setPin("")
              setError("")
              setReceipt("")
            }}>Review payment</Button>
          )}
        </article>
      ))}
      {nextBefore && <Button disabled={loading} onClick={() => void loadMore()}>Load more statements</Button>}
      {selected && (
        <div>
          <h3>Approve wallet payment</h3>
          <p>Pay PHP {selected.amountDue} for {selected.reference} from your merchant wallet.</p>
          <label>
            Four-digit MPIN
            <input type="password" inputMode="numeric" autoComplete="one-time-code"
              maxLength={4} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
          </label>
          <Button disabled={busy || pin.length !== 4} onClick={() => void pay("pin")}>
            {busy ? "Processing…" : "Approve with MPIN"}
          </Button>
          {biometricEnabled && (
            <Button disabled={busy} onClick={() => void pay("biometric")}>Approve with biometrics</Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={() => setSelected(null)}>Cancel</Button>
        </div>
      )}
    </section>
  )
}
