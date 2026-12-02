import { LoaderCircle, ShieldCheck, TriangleAlert } from "lucide-react"
import type { PublicCheckout } from "../lib/swiftpay"
import { APP_ROUTES } from "../lib/routes"
import PayPulseLogo from "../PayPulseLogo"
import SupportedByLogos from "../SupportedByLogos"
import { getSafeBrandColor, getSafeLogoUrl } from "./checkoutPresentation"

const TRUST_BADGES = [
  { src: "/checkout-badges/pci-dss.webp", alt: "PCI DSS" },
  { src: "/checkout-badges/iso-iec-27001.webp", alt: "ISO/IEC 27001" },
  {
    src: "/checkout-badges/bangko-sentral-ng-pilipinas.webp",
    alt: "Bangko Sentral ng Pilipinas",
  },
]

const FOOTER_LINKS = [
  { href: APP_ROUTES.customer, label: "Customer history" },
  { href: APP_ROUTES.privacy, label: "Privacy" },
  { href: APP_ROUTES.terms, label: "Terms" },
  { href: APP_ROUTES.contact, label: "Contact" },
]

export function CheckoutBrandHeader({
  checkout,
}: {
  checkout: PublicCheckout | null
}) {
  const logoUrl = getSafeLogoUrl(checkout?.logoUrl)
  return (
    <header className="checkout-brand">
      {logoUrl ? <img src={logoUrl} alt="" /> : <PayPulseLogo />}
      <span style={{ color: getSafeBrandColor(checkout?.brandColor) }}>
        PayPulse
      </span>
      <span className="checkout-secure">
        <ShieldCheck size={14} /> Secure checkout
      </span>
    </header>
  )
}

export function CheckoutLoading() {
  return (
    <div className="checkout-loading" role="status">
      <LoaderCircle size={24} className="checkout-spinner" />
      Loading checkout…
    </div>
  )
}

export function CheckoutUnavailable({ message }: { message: string }) {
  return (
    <div className="checkout-error">
      <TriangleAlert size={24} />
      <h1 id="checkout-title">Checkout unavailable</h1>
      <p>{message}</p>
      <button type="button" onClick={() => window.location.reload()}>
        Try again
      </button>
    </div>
  )
}

export function CheckoutFooter() {
  return (
    <footer className="checkout-footer">
      <div
        className="checkout-badges"
        role="group"
        aria-label="Security and regulatory badges"
      >
        {TRUST_BADGES.map(({ src, alt }) => (
          <img key={src} src={src} alt={alt} loading="lazy" />
        ))}
      </div>
      <span>Payments are processed through SwiftPay QRPH.</span>
      <SupportedByLogos />
      <nav aria-label="Customer, legal and support">
        {FOOTER_LINKS.map(({ href, label }) => (
          <a key={label} href={href}>
            {label}
          </a>
        ))}
      </nav>
    </footer>
  )
}
