import type { ReactNode } from "react"
import { ArrowDown, ArrowRight, Check, LockKeyhole } from "lucide-react"
import { APP_ROUTES } from "../lib/routes"
import SupportedByLogos from "../SupportedByLogos"
import {
  capabilities,
  downloadLinks,
  footerColumns,
  heroImage,
  onboardingSteps,
  paymentChannels,
  processImage,
  productHighlights,
  productScreens,
  securityPoints,
  type IconCard,
} from "./content"
import MarketingLink from "./MarketingLink"
import { BrandLink } from "./MarketingNavigation"

function SectionHeading({
  id,
  eyebrow,
  title,
  accent,
  children,
}: {
  id: string
  eyebrow: string
  title: string
  accent?: string
  children?: ReactNode
}) {
  return (
    <div className="drpay-section-heading" data-reveal="">
      <p className="drpay-eyebrow">{eyebrow}</p>
      <h2 id={id}>
        {title}
        {accent && (
          <>
            {" "}
            <span>{accent}</span>
          </>
        )}
      </h2>
      {children && <p className="drpay-section-lead">{children}</p>}
    </div>
  )
}

function IconCardGrid({ items, className }: { items: IconCard[]; className: string }) {
  return (
    <div className={`drpay-card-grid ${className}`}>
      {items.map(({ title, description, icon: Icon }) => (
        <article className="drpay-card" key={title} data-reveal="">
          <span className="drpay-card-icon">
            <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <h3>{title}</h3>
          <p>{description}</p>
        </article>
      ))}
    </div>
  )
}

export function HeroSection() {
  return (
    <section className="drpay-hero" aria-labelledby="drpay-hero-title">
      <div className="drpay-shell drpay-hero-grid">
        <div className="drpay-hero-copy">
          <p className="drpay-eyebrow">
            <span className="drpay-pulse" aria-hidden="true" />
            Merchant payments for the Philippines
          </p>
          <h1 id="drpay-hero-title">
            Payments, <span>made clearer.</span>
          </h1>
          <p className="drpay-hero-text">
            Collect, track, and manage business payments with one focused workspace on
            the web and on Android.
          </p>
          <div className="drpay-hero-actions">
            <a className="drpay-button" href={APP_ROUTES.merchantSignIn}>
              Go to merchant sign-in
              <ArrowRight size={17} aria-hidden="true" />
            </a>
            <a className="drpay-text-link" href="#capabilities">
              Explore PayPulse <ArrowDown size={16} aria-hidden="true" />
            </a>
          </div>
          <p className="drpay-hero-note">
            <LockKeyhole size={16} aria-hidden="true" />
            Merchant access with verified-device sign-in
          </p>
        </div>

        <div className="drpay-hero-visual">
          <div className="drpay-hero-photo">
            <img
              src={heroImage.src}
              alt={heroImage.alt}
              width={1400}
              height={933}
              fetchPriority="high"
            />
          </div>
          <div className="drpay-hero-card" aria-hidden="true">
            <span className="drpay-hero-card-icon">
              <Check size={20} strokeWidth={2.4} />
            </span>
            <span>
              <small>Payment received</small>
              <strong>₱1,250.00</strong>
              <small>via QRPH · just now</small>
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}

export function PaymentChannelsSection() {
  return (
    <section className="drpay-channels" id="channels" aria-labelledby="drpay-channels-title">
      <div className="drpay-shell">
        <SectionHeading
          id="drpay-channels-title"
          eyebrow="Payment methods"
          title="Connected to local payment rails."
        >
          Explore the collection and transfer methods available to your merchant account.
        </SectionHeading>
        <div className="drpay-channel-list">
          {paymentChannels.map((channel) => (
            <article className="drpay-channel-card" key={channel.name} data-reveal="">
              <span className="drpay-channel-logo">
                <img src={channel.logo} alt="" loading="lazy" />
              </span>
              <h3>{channel.name}</h3>
              <p>{channel.description}</p>
            </article>
          ))}
        </div>
        <p className="drpay-disclaimer">
          Payment method availability depends on merchant onboarding, provider approval,
          and the receiving institution.
        </p>
      </div>
    </section>
  )
}

export function CapabilitiesSection() {
  return (
    <section
      className="drpay-capabilities"
      id="capabilities"
      aria-labelledby="drpay-capabilities-title"
    >
      <div className="drpay-shell">
        <SectionHeading
          id="drpay-capabilities-title"
          eyebrow="One connected workspace"
          title="Less switching."
          accent="More perspective."
        >
          The tools you need to follow the flow of money and keep the details close at hand.
        </SectionHeading>
        <IconCardGrid items={capabilities} className="drpay-capability-grid" />
      </div>
    </section>
  )
}

export function ProductSection() {
  return (
    <section className="drpay-product" id="app" aria-labelledby="drpay-product-title">
      <div className="drpay-shell drpay-product-grid">
        <div>
          <SectionHeading
            id="drpay-product-title"
            eyebrow="The PayPulse app"
            title="Your workspace,"
            accent="in your pocket."
          >
            Track incoming payments, review account activity, and send funds to
            supported banks and wallets. Approve outgoing transfers with your MPIN.
          </SectionHeading>
          <ul className="drpay-product-points">
            {productHighlights.map((point) => (
              <li key={point} data-reveal="">
                <Check size={18} strokeWidth={2.4} aria-hidden="true" />
                {point}
              </li>
            ))}
          </ul>
          <MarketingLink link={downloadLinks.apk} className="drpay-button drpay-button-light">
            {downloadLinks.apk.label} <ArrowRight size={17} aria-hidden="true" />
          </MarketingLink>
        </div>
        <div className="drpay-phone-showcase">
          {productScreens.map((screen) => (
            <figure className="drpay-phone-frame" key={screen.src} data-reveal="">
              <div className="drpay-phone-screen">
                <img
                  src={screen.src}
                  alt={screen.alt}
                  width={590}
                  height={1280}
                  loading={screen.priority ? "eager" : "lazy"}
                />
              </div>
              <figcaption>{screen.caption}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}

export function GettingStartedSection() {
  return (
    <section className="drpay-process" id="how" aria-labelledby="drpay-process-title">
      <div className="drpay-shell drpay-process-grid">
        <div className="drpay-process-photo" data-reveal="">
          <img
            src={processImage.src}
            alt={processImage.alt}
            width={900}
            height={1350}
            loading="lazy"
          />
        </div>
        <div>
          <SectionHeading
            id="drpay-process-title"
            eyebrow="Getting started"
            title="A considered start."
            accent="A clearer day."
          >
            Set up your merchant workspace, configure the tools available to your account,
            and manage activity from one place.
          </SectionHeading>
          <ol className="drpay-steps">
            {onboardingSteps.map((step, index) => (
              <li className="drpay-step" key={step.title} data-reveal="">
                <span className="drpay-step-number" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                </div>
              </li>
            ))}
          </ol>
          <a className="drpay-text-link" href={APP_ROUTES.merchantSignIn}>
            Open merchant sign-in <ArrowRight size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  )
}

export function SecuritySection() {
  return (
    <section className="drpay-security" id="security" aria-labelledby="drpay-security-title">
      <div className="drpay-shell">
        <SectionHeading
          id="drpay-security-title"
          eyebrow="Access with care"
          title="Your account."
          accent="Protected at sign in."
        >
          Verify new devices by email, then sign in using a supported method. Approve
          every outgoing transfer with your MPIN.
        </SectionHeading>
        <IconCardGrid items={securityPoints} className="drpay-security-grid" />
        <a className="drpay-text-link drpay-security-link" href={APP_ROUTES.merchantSignIn}>
          Sign in to your account <ArrowRight size={16} aria-hidden="true" />
        </a>
      </div>
    </section>
  )
}

export function DownloadSection() {
  return (
    <section className="drpay-cta" aria-labelledby="drpay-cta-title">
      <div className="drpay-shell">
        <div className="drpay-cta-panel" data-reveal="">
          <p className="drpay-eyebrow">Your next step starts here</p>
          <h2 id="drpay-cta-title">
            Make room for <span>clearer payments.</span>
          </h2>
          <p>
            Join the PayPulse Google Play internal test if you are an invited
            tester, or download the APK directly. You can also sign in to your
            merchant workspace on the web.
          </p>
          <div className="drpay-cta-actions">
            <MarketingLink link={downloadLinks.apk} className="drpay-button drpay-button-light">
              {downloadLinks.apk.label} <ArrowRight size={17} aria-hidden="true" />
            </MarketingLink>
            <MarketingLink link={downloadLinks.play} className="drpay-cta-link" />
            <MarketingLink link={downloadLinks.signIn} className="drpay-cta-link" />
          </div>
        </div>
      </div>
    </section>
  )
}

export function MarketingFooter() {
  return (
    <footer className="drpay-footer">
      <div className="drpay-shell">
        <div className="drpay-footer-grid">
          <div className="drpay-footer-brand">
            <BrandLink />
            <p>Merchant payments, made clearer.</p>
            <SupportedByLogos />
          </div>
          {footerColumns.map((column) => (
            <nav key={column.title} aria-label={`${column.title} links`}>
              <h2>{column.title}</h2>
              <ul>
                {column.links.map((link) => (
                  <li key={link.label}>
                    <MarketingLink link={link} />
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="drpay-footer-bottom">
          <span>© {new Date().getFullYear()} PayPulse. All rights reserved.</span>
          <span>Payment method availability depends on merchant onboarding.</span>
        </div>
      </div>
    </footer>
  )
}
