import type { ReactNode } from "react"
import { CheckCircle2, Clock3, TriangleAlert } from "lucide-react"
import type { PublicCheckout } from "../lib/swiftpay"

const PAID_STATUSES = ["EXECUTED", "MANUALLY_PAID"]
const TERMINAL_STATUSES = [...PAID_STATUSES, "CANCELED", "REJECTED", "EXPIRED"]
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/

export type CheckoutStatusPresentation = {
  label: string
  className: string
  icon: ReactNode
}

export function isPaidCheckoutStatus(status: string) {
  return PAID_STATUSES.includes(status)
}

export function isTerminalCheckoutStatus(status: string) {
  return TERMINAL_STATUSES.includes(status)
}

export function isInactiveCheckoutStatus(status: string) {
  return status === "CANCELED" || status === "REJECTED"
}

export function getCheckoutStatusPresentation(
  checkout: Pick<PublicCheckout, "status" | "statusCheckUnavailable">,
): CheckoutStatusPresentation {
  if (checkout.status === "MANUALLY_PAID") {
    return {
      label: "Payment confirmed by the merchant",
      className: "checkout-status-paid",
      icon: <CheckCircle2 size={18} />,
    }
  }
  if (checkout.status === "EXECUTED") {
    return {
      label: "Payment received",
      className: "checkout-status-paid",
      icon: <CheckCircle2 size={18} />,
    }
  }
  if (checkout.status === "EXPIRED") {
    return {
      label: "This checkout has expired",
      className: "checkout-status-terminal",
      icon: <TriangleAlert size={18} />,
    }
  }
  if (isInactiveCheckoutStatus(checkout.status)) {
    return {
      label: "Payment was not completed",
      className: "checkout-status-terminal",
      icon: <TriangleAlert size={18} />,
    }
  }
  if (checkout.statusCheckUnavailable) {
    return {
      label: "Payment status is temporarily unavailable",
      className: "checkout-status-warning",
      icon: <TriangleAlert size={18} />,
    }
  }
  return {
    label: "Waiting for payment",
    className: "checkout-status-pending",
    icon: <Clock3 size={18} />,
  }
}

export function formatCheckoutAmountValue(amount: number) {
  return amount.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export function formatCheckoutAmount(
  checkout: Pick<PublicCheckout, "amount" | "currency">,
) {
  return `${checkout.currency} ${formatCheckoutAmountValue(checkout.amount)}`
}

export function getCheckoutInstructions(
  checkout: Pick<PublicCheckout, "checkoutInstructions" | "institutionName">,
) {
  const institution = checkout.institutionName || "bank"
  const instructions =
    checkout.checkoutInstructions ||
    `Open your ${institution} or supported banking app.\nOpen your ${institution} QR scanner and scan the code above.\nConfirm the PHP amount before completing payment.`
  return instructions.split(/\r?\n/)
}

/** Merchant colors are applied only when they are plain six-digit hex values. */
export function getSafeBrandColor(color?: string | null) {
  return HEX_COLOR.test(color || "") ? color || undefined : undefined
}

/** Merchant logos are shown only from HTTPS URLs. */
export function getSafeLogoUrl(url?: string | null) {
  return url?.startsWith("https://") ? url : undefined
}
