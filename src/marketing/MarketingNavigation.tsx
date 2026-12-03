import { useEffect, useRef, useState, type MouseEvent } from "react"
import { ArrowRight, Menu, X } from "lucide-react"
import { APP_ROUTES } from "../lib/routes"
import PayPulseLogo from "../PayPulseLogo"
import { navigationLinks } from "./content"

export function BrandLink() {
  return (
    <a className="drpay-brand" href="#top" aria-label="PayPulse home">
      <PayPulseLogo showName nameClassName="drpay-wordmark" />
    </a>
  )
}

export default function MarketingNavigation() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [isScrolled, setIsScrolled] = useState(false)
  const menuToggleRef = useRef<HTMLButtonElement>(null)
  const navigationRef = useRef<HTMLElement>(null)
  const MenuToggleIcon = isMobileMenuOpen ? X : Menu

  useEffect(() => {
    const updateScrolled = () => setIsScrolled(window.scrollY > 8)
    const desktop = window.matchMedia("(min-width: 901px)")
    const resetMenu = () => setIsMobileMenuOpen(false)
    updateScrolled()
    window.addEventListener("scroll", updateScrolled, { passive: true })
    desktop.addEventListener("change", resetMenu)
    return () => {
      window.removeEventListener("scroll", updateScrolled)
      desktop.removeEventListener("change", resetMenu)
    }
  }, [])

  useEffect(() => {
    if (!isMobileMenuOpen) return
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !navigationRef.current?.contains(event.target)) {
        if (navigationRef.current?.contains(document.activeElement)) {
          menuToggleRef.current?.focus()
        }
        setIsMobileMenuOpen(false)
      }
    }
    document.addEventListener("pointerdown", dismissOutside)
    return () => document.removeEventListener("pointerdown", dismissOutside)
  }, [isMobileMenuOpen])

  const closeMobileMenu = () => setIsMobileMenuOpen(false)
  const followSection = (event: MouseEvent<HTMLAnchorElement>) => {
    closeMobileMenu()
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const section = document.getElementById(event.currentTarget.hash.slice(1))
    const heading = section?.querySelector<HTMLElement>("h1, h2")
    if (heading) {
      // Keep the destination out of the tab order while making it a focus target.
      heading.tabIndex = -1
      requestAnimationFrame(() => heading.focus({ preventScroll: true }))
    }
  }

  return (
    <header className="drpay-header" data-scrolled={isScrolled}>
      <nav
        ref={navigationRef}
        className="drpay-nav drpay-shell"
        aria-label="Main navigation"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) closeMobileMenu()
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && isMobileMenuOpen) {
            event.preventDefault()
            closeMobileMenu()
            menuToggleRef.current?.focus()
          }
        }}
      >
        <BrandLink />
        <button
          ref={menuToggleRef}
          className="drpay-mobile-menu-toggle"
          type="button"
          aria-label={isMobileMenuOpen ? "Close menu" : "Open menu"}
          aria-expanded={isMobileMenuOpen}
          aria-controls="drpay-nav-panel"
          onClick={() => setIsMobileMenuOpen((isOpen) => !isOpen)}
        >
          <MenuToggleIcon size={20} aria-hidden="true" />
        </button>
        <div className="drpay-nav-panel" id="drpay-nav-panel" data-open={isMobileMenuOpen}>
          <div className="drpay-nav-links">
            {navigationLinks.map(({ href, label }) => (
              <a key={href} href={href} onClick={followSection}>{label}</a>
            ))}
          </div>
          <div className="drpay-nav-actions">
            <a className="drpay-login" href={APP_ROUTES.merchantSignIn} onClick={closeMobileMenu}>
              Sign in
            </a>
            <a
              className="drpay-button drpay-button-small"
              href={APP_ROUTES.androidAppListing}
              target="_blank"
              rel="noopener noreferrer"
              onClick={closeMobileMenu}
            >
              Join Google Play testing <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </nav>
    </header>
  )
}
