import type { ReactNode } from "react"
import type { LinkItem } from "./content"

/** Renders a content link, adding safe external-link and download attributes. */
export default function MarketingLink({
  link,
  className,
  onClick,
  children,
}: {
  link: LinkItem
  className?: string
  onClick?: () => void
  children?: ReactNode
}) {
  return (
    <a
      className={className}
      href={link.href}
      onClick={onClick}
      download={link.download || undefined}
      target={link.external ? "_blank" : undefined}
      rel={link.external ? "noopener noreferrer" : undefined}
    >
      {children ?? link.label}
    </a>
  )
}
