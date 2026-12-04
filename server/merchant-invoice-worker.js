import { enrollMerchantFeeBilling, issueDueMerchantFeeInvoices, queueOverdueMerchantFeeNotices } from "./merchant-invoice-scheduler.js"
import { dispatchMerchantInvoiceEmails } from "./merchant-invoice-delivery.js"

export function createMerchantInvoiceWorker({ pool, from, apiKey, portalUrl, logger = console, fetchImpl }) {
  let running = false
  async function run() {
    if (running) return false
    running = true
    try {
      const cutover = await pool.query(
        "SELECT starts_at <= NOW() AS active FROM merchant_fee_cutover WHERE singleton",
      )
      if (!cutover.rowCount) return true
      await enrollMerchantFeeBilling(pool)
      if (!cutover.rows[0].active) return true
      await issueDueMerchantFeeInvoices(pool)
      await queueOverdueMerchantFeeNotices(pool)
      const options = { pool, from, apiKey, portalUrl, logger, ...(fetchImpl ? { fetchImpl } : {}) }
      await dispatchMerchantInvoiceEmails(options)
      await dispatchMerchantInvoiceEmails({ ...options, kind: "overdue" })
      return true
    } finally {
      running = false
    }
  }
  function start() {
    const cycle = () => {
      void run().catch((error) => logger.error("Merchant invoice worker cycle failed", {
        error: error instanceof Error ? error.message : String(error),
      }))
    }
    cycle()
    const timer = setInterval(cycle, 60_000)
    timer.unref()
    return timer
  }
  return { run, start }
}
