import { ApiError } from "./lib/swiftpay"

export function getPushReceivePermission(
  status: { receive?: unknown } | null | undefined,
) {
  const receive = status?.receive
  if (
    receive === "granted" ||
    receive === "denied" ||
    receive === "prompt" ||
    receive === "prompt-with-rationale"
  ) {
    return receive
  }
  throw new Error(
    "Android did not return notification permission status. Update PayPulse and try again.",
  )
}

export function isTerminalPaymentStatus(status: string) {
  return [
    "PAID",
    "EXECUTED",
    "MANUALLY_PAID",
    "INACTIVE",
    "CANCELED",
    "REJECTED",
    "EXPIRED",
    "FAILED",
  ].includes(status.toUpperCase())
}

export function isConfirmedPaymentStatus(status: string) {
  return ["PAID", "EXECUTED", "MANUALLY_PAID"].includes(status.toUpperCase())
}

export function compareAppVersions(left: string, right: string) {
  const leftParts = left.split(".").map(Number)
  const rightParts = right.split(".").map(Number)
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index])
      return leftParts[index] - rightParts[index]
  }
  return 0
}

export function getUsdtServiceErrorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError && error.status === 404) {
    return "The USDT service is unavailable on this API. Deploy the latest PayPulse API backend and verify its configured URL."
  }
  return error instanceof Error ? error.message : fallback
}
