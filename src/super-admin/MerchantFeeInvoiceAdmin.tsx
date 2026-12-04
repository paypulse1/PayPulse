import { useEffect, useState } from "react"
import { Button } from "../AppPrimitives"
import { getAdminMerchantFeeInvoices, resolveAdminInvoiceEmail, type AdminMerchantFeeInvoice } from "../lib/swiftpay"

export default function MerchantFeeInvoiceAdmin({ canResolve }: { canResolve: boolean }) {
  const [items, setItems] = useState<AdminMerchantFeeInvoice[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [review, setReview] = useState<{ id: string; kind: "initial" | "overdue" } | null>(null)
  const [decision, setDecision] = useState<"accepted" | "retry">("accepted")
  const [evidence, setEvidence] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    getAdminMerchantFeeInvoices().then((page) => {
      if (!active) return
      setItems(page.items)
      setCursor(page.nextBefore)
    }).catch((failure) => {
      if (active) setError(failure instanceof Error ? failure.message : "Could not load statements.")
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  async function loadMore() {
    if (!cursor || loading) return
    setLoading(true)
    setError("")
    try {
      const page = await getAdminMerchantFeeInvoices(cursor)
      setItems((previous) => [...previous, ...page.items])
      setCursor(page.nextBefore)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load more statements.")
    } finally {
      setLoading(false)
    }
  }

  async function resolveReview() {
    if (!review || saving) return
    setSaving(true)
    setError("")
    setMessage("")
    try {
      const result = await resolveAdminInvoiceEmail(review.id, review.kind, decision, evidence.trim())
      if ("approvalRequired" in result) {
        setMessage("A second staff member must approve this exact decision. After approval, submit it again without changing the evidence.")
      } else {
        const page = await getAdminMerchantFeeInvoices()
        setItems(page.items)
        setCursor(page.nextBefore)
        setReview(null)
        setEvidence("")
        setMessage(result.status === "sent" ? "Provider acceptance recorded." : "A new delivery attempt was queued.")
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not resolve the email review.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="admin-card" aria-label="Merchant collection fee statements">
      <h2>Merchant collection fee statements</h2>
      <p>Review payment and email delivery status. Manual-review emails require investigation before resending.</p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {loading && <p>Loading statements…</p>}
      {!loading && !error && !items.length && <p>No statements are available.</p>}
      {items.map((invoice) => (
        <article key={invoice.id}>
          <strong>{invoice.reference}</strong>
          <p>{invoice.merchantEmail} · {invoice.billingMonth} · PHP {invoice.amountDue} · {invoice.status.replace(/_/g, " ")}</p>
          <p>Statement email: {invoice.emailStatus.replace(/_/g, " ")}
            {invoice.overdueEmailStatus && ` · Overdue notice: ${invoice.overdueEmailStatus.replace(/_/g, " ")}`}</p>
          {(invoice.emailError || invoice.overdueEmailError) && (
            <p role="alert">{invoice.emailError || invoice.overdueEmailError}</p>
          )}
          {canResolve && (["initial", "overdue"] as const).map((kind) =>
            (kind === "initial" ? invoice.emailStatus : invoice.overdueEmailStatus) === "manual_review" && (
              <Button key={kind} onClick={() => { setReview({ id: invoice.id, kind }); setEvidence(""); setMessage("") }}>
                Review {kind === "initial" ? "statement email" : "overdue notice"}
              </Button>
            ),
          )}
        </article>
      ))}
      {review && (
        <div className="admin-invite-form">
          <strong>Review {review.kind} email for {review.id}</strong>
          <p>Investigate provider records first. Retry only after verifying that the provider did not accept the previous attempt; otherwise it may send a duplicate.</p>
          <label>Decision
            <select value={decision} onChange={(event) => setDecision(event.target.value as "accepted" | "retry")}>
              <option value="accepted">Provider acceptance verified</option>
              <option value="retry">Provider did not accept; authorize a new attempt</option>
            </select>
          </label>
          <label>Verification evidence
            <textarea value={evidence} maxLength={500} onChange={(event) => setEvidence(event.target.value)} />
          </label>
          <Button disabled={saving || evidence.trim().length < 10} onClick={() => void resolveReview()}>
            Request or apply approved decision
          </Button>
          <Button variant="secondary" disabled={saving} onClick={() => setReview(null)}>Cancel</Button>
        </div>
      )}
      {cursor && <Button disabled={loading} onClick={() => void loadMore()}>Load more statements</Button>}
    </section>
  )
}
