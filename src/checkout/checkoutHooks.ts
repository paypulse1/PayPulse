import { useEffect, useState } from "react"
import { getPublicCheckout, type PublicCheckout } from "../lib/swiftpay"

export const CHECKOUT_POLL_INTERVAL_MS = 10_000
export const COPIED_FEEDBACK_MS = 1800
export const COPY_REFERENCE_ERROR =
  "Could not copy the payment reference. You can select and copy it manually."

/** Loads a public checkout and refreshes it until the page unmounts. */
export function usePublicCheckout(code: string) {
  const [checkout, setCheckout] = useState<PublicCheckout | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const result = await getPublicCheckout(code)
        if (active) {
          setCheckout(result)
          setError("")
        }
      } catch (requestError) {
        if (active)
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Could not load this checkout.",
          )
      }
    }
    void refresh()
    const timer = window.setInterval(
      () => void refresh(),
      CHECKOUT_POLL_INTERVAL_MS,
    )
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [code])

  return { checkout, error, setError }
}

/** Copies text and briefly reports success; failures go to `onError`. */
export function useCopyFeedback(onError: (message: string) => void) {
  const [copied, setCopied] = useState(false)

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS)
    } catch {
      onError(COPY_REFERENCE_ERROR)
    }
  }

  return { copied, copy }
}
