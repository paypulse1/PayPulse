export function merchantInvoiceFeatureFlags(env) {
  const allowed = env.SWIFTPAY_ENV !== "production"
  return {
    api: allowed && env.MERCHANT_INVOICES_ENABLED === "true",
    worker: allowed && env.MERCHANT_INVOICE_WORKER_ENABLED === "true",
  }
}
