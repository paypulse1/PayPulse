import { useRef } from "react"
import "./marketing/marketing.css"
import MarketingNavigation from "./marketing/MarketingNavigation"
import {
  CapabilitiesSection,
  DownloadSection,
  GettingStartedSection,
  HeroSection,
  MarketingFooter,
  PaymentChannelsSection,
  ProductSection,
  SecuritySection,
} from "./marketing/MarketingSections"
import { useRevealOnScroll } from "./marketing/useRevealOnScroll"

export default function MarketingHome() {
  const rootRef = useRef<HTMLDivElement>(null)
  useRevealOnScroll(rootRef)

  return (
    <div className="drpay-home" id="top" ref={rootRef}>
      <a className="drpay-skip-link" href="#drpay-content">
        Skip to main content
      </a>
      <MarketingNavigation />
      <main id="drpay-content" tabIndex={-1}>
        <HeroSection />
        <PaymentChannelsSection />
        <CapabilitiesSection />
        <ProductSection />
        <GettingStartedSection />
        <SecuritySection />
        <DownloadSection />
      </main>
      <MarketingFooter />
    </div>
  )
}
