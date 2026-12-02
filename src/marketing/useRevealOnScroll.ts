import { useEffect, type RefObject } from "react"

const READY_CLASS = "mk-reveal-ready"

/**
 * Fades in elements marked with `data-reveal` as they scroll into view.
 *
 * Elements are only hidden once this hook has run, so content stays visible
 * without JavaScript, and everything is shown immediately for reduced motion.
 */
export function useRevealOnScroll(rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const targets = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"))
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches

    if (reduceMotion || !("IntersectionObserver" in window)) {
      targets.forEach((target) => (target.dataset.reveal = "shown"))
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          ;(entry.target as HTMLElement).dataset.reveal = "shown"
          observer.unobserve(entry.target)
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    )
    targets.forEach((target) => observer.observe(target))
    root.classList.add(READY_CLASS)

    return () => {
      observer.disconnect()
      root.classList.remove(READY_CLASS)
    }
  }, [rootRef])
}
