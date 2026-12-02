type PayPulseLogoProps = {
  className?: string
  showName?: boolean
  nameClassName?: string
}

export default function PayPulseLogo({
  className = "",
  showName = false,
  nameClassName = "",
}: PayPulseLogoProps) {
  return (
    <span className={`paypulse-logo ${className}`.trim()}>
      <img
        className="paypulse-logo-mark"
        src="/paypulse-mark.png"
        width={368}
        height={368}
        decoding="async"
        alt={showName ? "" : "PayPulse"}
        aria-hidden={showName ? true : undefined}
      />
      {showName && (
        <strong className={`paypulse-logo-name ${nameClassName}`.trim()}>
          <span>Pay</span>
          <span className="paypulse-wordmark-accent">Pulse</span>
        </strong>
      )}
    </span>
  )
}
