import { useState } from "react"
import { Capacitor } from "@capacitor/core"
import { Share } from "@capacitor/share"
import { Copy, Share2 } from "lucide-react"
import { Button } from "./AppPrimitives"

export function PaymentLinkActions({ url }: { url: string }) {
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")

  async function copyLink() {
    setError("")
    try {
      await navigator.clipboard.writeText(url)
      setMessage("Payment link copied.")
    } catch {
      setMessage("")
      setError(
        "Could not copy the payment link. Open it and copy the URL from your browser.",
      )
    }
  }

  async function shareLink() {
    setError("")
    setMessage("")
    try {
      if (Capacitor.isNativePlatform()) {
        await Share.share({
          title: "Payment link",
          url,
          dialogTitle: "Share payment link",
        })
      } else if (navigator.share) {
        await navigator.share({ title: "Payment link", url })
      } else {
        await copyLink()
      }
    } catch (shareError) {
      if (shareError instanceof Error && shareError.name === "AbortError")
        return
      setError(
        shareError instanceof Error
          ? shareError.message
          : "Could not share this payment link.",
      )
    }
  }

  return (
    <section className="payment-link-share" aria-label="Share payment link">
      <span className="eyebrow">YOUR HOSTED CHECKOUT LINK</span>
      <a href={url} target="_blank" rel="noopener noreferrer">
        {url}
      </a>
      <div className="payment-link-share-actions">
        <Button
          variant="secondary"
          icon={<Copy size={15} />}
          onClick={() => void copyLink()}
        >
          Copy link
        </Button>
        <Button
          variant="secondary"
          icon={<Share2 size={15} />}
          onClick={() => void shareLink()}
        >
          Share link
        </Button>
      </div>
      {message && (
        <p className="payment-link-share-message" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="payment-link-share-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
