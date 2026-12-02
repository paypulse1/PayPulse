import { useEffect, useRef, useState } from "react"
import { AlertCircle } from "lucide-react"
import { getMerchantCheckoutPreferences, type MerchantCheckoutPreferences } from "./lib/swiftpay"

export const DEFAULT_CHECKOUT_BRANDING: MerchantCheckoutPreferences = {
  checkoutInstructions:
    "Open your {bank} or supported banking app.\nOpen your {bank} QR scanner and scan the code above.\nConfirm the PHP amount before completing payment.",
  emailSubject: "PayPulse: Payment request · {{reference}}",
  emailMessage:
    "A payment has been requested. Review the details below to continue.",
  emailBrandColor: "#153e2c",
  emailLogoUrl: "",
}

export function useMerchantCheckoutBranding() {
  const [branding, setBranding] = useState(DEFAULT_CHECKOUT_BRANDING)
  const [brandingLoading, setBrandingLoading] = useState(true)
  const [brandingLoadError, setBrandingLoadError] = useState("")
  const [retryVersion, setRetryVersion] = useState(0)
  useEffect(() => {
    let active = true
    setBrandingLoading(true)
    setBrandingLoadError("")
    getMerchantCheckoutPreferences()
      .then((preferences) => {
        if (active) setBranding(preferences)
      })
      .catch((error) => {
        if (active)
          setBrandingLoadError(
            error instanceof Error
              ? error.message
              : "Could not load saved checkout branding.",
          )
      })
      .finally(() => {
        if (active) setBrandingLoading(false)
      })
    return () => {
      active = false
    }
  }, [retryVersion])
  return {
    branding,
    setBranding,
    brandingLoading,
    brandingLoadError,
    retryBranding: () => setRetryVersion((version) => version + 1),
  }
}

export function CheckoutBrandingFields({
  value,
  onChange,
}: {
  value: MerchantCheckoutPreferences
  onChange: (value: MerchantCheckoutPreferences) => void
}) {
  function update<K extends keyof MerchantCheckoutPreferences>(
    key: K,
    nextValue: MerchantCheckoutPreferences[K],
  ) {
    onChange({ ...value, [key]: nextValue })
  }

  const messageInput = useRef<HTMLTextAreaElement>(null)

  function insertEmailFormatting(before: string, after = before) {
    const input = messageInput.current
    if (!input) return
    const start = input.selectionStart
    const end = input.selectionEnd
    const selected = value.emailMessage.slice(start, end)
    const insertion = selected || "text"
    const nextMessage =
      value.emailMessage.slice(0, start) +
      before +
      insertion +
      after +
      value.emailMessage.slice(end)
    update("emailMessage", nextMessage)
    requestAnimationFrame(() => {
      input.focus()
      input.setSelectionRange(
        start + before.length,
        start + before.length + insertion.length,
      )
    })
  }

  function insertEmailBlock(prefix: string) {
    const input = messageInput.current
    if (!input) return
    const start = input.selectionStart
    const end = input.selectionEnd
    const selected = value.emailMessage.slice(start, end) || "text"
    const block = selected
      .split("\n")
      .map((line) => `${prefix}${line}`)
      .join("\n")
    const nextMessage =
      value.emailMessage.slice(0, start) + block + value.emailMessage.slice(end)
    update("emailMessage", nextMessage)
    requestAnimationFrame(() => {
      input.focus()
      input.setSelectionRange(start, start + block.length)
    })
  }

  return (
    <div className="checkout-branding-fields">
      <label>
        <span>Checkout payment instructions</span>
        <textarea
          value={value.checkoutInstructions}
          maxLength={600}
          onChange={(event) =>
            update("checkoutInstructions", event.target.value)
          }
          rows={4}
        />
        <small>
          Use {`{bank}`} to insert the selected bank or payment app.
        </small>
      </label>
      <label>
        <span>Payment request email subject</span>
        <input
          value={value.emailSubject}
          maxLength={160}
          onChange={(event) => update("emailSubject", event.target.value)}
        />
        <small>
          Available placeholders: {`{{title}}`}, {`{{amount}}`},{" "}
          {`{{reference}}`}.
        </small>
      </label>
      <label>
        <span>Payment request email message</span>
        <div
          className="email-format-toolbar"
          role="group"
          aria-label="Email message formatting"
        >
          <button
            type="button"
            aria-label="Bold"
            title="Bold"
            onClick={() => insertEmailFormatting("**")}
          >
            B
          </button>
          <button
            type="button"
            aria-label="Italic"
            title="Italic"
            onClick={() => insertEmailFormatting("*")}
          >
            <em>I</em>
          </button>
          <button
            type="button"
            aria-label="Underline"
            title="Underline"
            onClick={() => insertEmailFormatting("__")}
          >
            <u>U</u>
          </button>
          <button
            type="button"
            aria-label="Strikethrough"
            title="Strikethrough"
            onClick={() => insertEmailFormatting("~~")}
          >
            <s>S</s>
          </button>
          <button
            type="button"
            aria-label="Insert link"
            title="Insert link"
            onClick={() => insertEmailFormatting("[", "](https://example.com)")}
          >
            Link
          </button>
          <button
            type="button"
            aria-label="Heading"
            title="Heading"
            onClick={() => insertEmailBlock("## ")}
          >
            H
          </button>
          <button
            type="button"
            aria-label="Bulleted list"
            title="Bulleted list"
            onClick={() => insertEmailBlock("- ")}
          >
            • List
          </button>
          <button
            type="button"
            aria-label="Numbered list"
            title="Numbered list"
            onClick={() => insertEmailBlock("1. ")}
          >
            1. List
          </button>
          <button
            type="button"
            aria-label="Quote"
            title="Quote"
            onClick={() => insertEmailBlock("> ")}
          >
            Quote
          </button>
          <button
            type="button"
            aria-label="Inline code"
            title="Inline code"
            onClick={() => insertEmailFormatting("`")}
          >
            {"</>"}
          </button>
        </div>
        <textarea
          ref={messageInput}
          value={value.emailMessage}
          maxLength={1000}
          onChange={(event) => update("emailMessage", event.target.value)}
          rows={4}
        />
        <small>
          Supports headings, bold, italic, underline, strikethrough, links,
          quotes, inline code, and ordered or bulleted lists. Placeholders:{" "}
          {`{{title}}`}, {`{{amount}}`}, {`{{reference}}`}, {`{{checkout_url}}`}
          .
        </small>
      </label>
      <label>
        <span>Brand logo URL (optional)</span>
        <input
          type="url"
          value={value.emailLogoUrl}
          maxLength={2048}
          onChange={(event) => update("emailLogoUrl", event.target.value)}
          placeholder="https://example.com/logo.png"
        />
        <small>Use a public HTTPS image URL.</small>
      </label>
      <label className="checkout-brand-color">
        <span>Brand color</span>
        <input
          type="color"
          value={value.emailBrandColor}
          onChange={(event) => update("emailBrandColor", event.target.value)}
        />
        <code>{value.emailBrandColor}</code>
      </label>
    </div>
  )
}

export function PaymentBrandingOverrides({
  branding,
  setBranding,
  brandingLoading,
  brandingLoadError,
  retryBranding,
}: {
  branding: MerchantCheckoutPreferences
  setBranding: (branding: MerchantCheckoutPreferences) => void
  brandingLoading: boolean
  brandingLoadError: string
  retryBranding: () => void
}) {
  return (
    <>
      {brandingLoadError && (
        <div className="inline-error" role="alert">
          <AlertCircle size={15} />
          <span>{brandingLoadError}</span>
          <button
            type="button"
            className="profile-inline-action"
            onClick={retryBranding}
          >
            Retry
          </button>
        </div>
      )}
      <details className="checkout-branding-overrides">
        <summary>
          Customize this request
          {brandingLoading && <small>Loading saved defaults…</small>}
        </summary>
        <p>Changes here apply only to this payment request.</p>
        <CheckoutBrandingFields value={branding} onChange={setBranding} />
      </details>
    </>
  )
}
