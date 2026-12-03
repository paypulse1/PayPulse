import {
  ClipboardList,
  Fingerprint,
  KeyRound,
  Link2,
  MailCheck,
  Smartphone,
  type LucideIcon,
} from "lucide-react"
import { APP_ROUTES } from "../lib/routes"

export type LinkItem = {
  href: string
  label: string
  external?: boolean
  download?: boolean | string
}

export type IconCard = {
  title: string
  description: string
  icon: LucideIcon
}

export const navigationLinks: LinkItem[] = [
  { href: "#channels", label: "Payment methods" },
  { href: "#capabilities", label: "Platform" },
  { href: "#how", label: "Getting started" },
]

export const heroImage = {
  src: "/marketing/merchant-counter.jpg",
  alt: "A cafe owner taking a QR code payment from a customer at the counter",
}

export const paymentChannels = [
  {
    name: "QRPH",
    logo: "/bank-logos/qrph.svg",
    description:
      "Let customers pay by scanning a QR code with supported bank and e-wallet apps.",
  },
  {
    name: "InstaPay",
    logo: "/bank-logos/instapay.png",
    description:
      "Send supported bank and e-wallet transfers that arrive in real time.",
  },
  {
    name: "PESONet",
    logo: "/bank-logos/pesonet.png",
    description:
      "Send supported batch bank transfers for larger or scheduled payouts.",
  },
]

export const capabilities: IconCard[] = [
  {
    title: "Keep activity in view",
    description:
      "Review balances, receipts, and payment activity from one merchant workspace instead of piecing them together.",
    icon: ClipboardList,
  },
  {
    title: "Give customers a clear path",
    description:
      "Create payment links and hosted checkout pages so customers always know where and how to pay.",
    icon: Link2,
  },
  {
    title: "Work from your phone",
    description:
      "Use the PayPulse Android app to collect, send, and check payments wherever your business takes you.",
    icon: Smartphone,
  },
]

export const productHighlights = [
  "Choose from supported banks and e-wallets when you send",
  "Review balances, receipts, and recent activity at a glance",
  "Approve every outgoing transfer with your MPIN",
]

export const productScreens = [
  {
    src: "/IMG_20261101_183405_888.jpg",
    alt: "PayPulse transfer form with recipient and amount fields",
    caption: "Send with a clear, guided form",
    priority: true,
  },
  {
    src: "/IMG_20261101_183405_701.jpg",
    alt: "PayPulse bank and wallet selection screen",
    caption: "Choose a bank or wallet",
    priority: false,
  },
]

export const processImage = {
  src: "/marketing/merchant-orders.jpg",
  alt: "A small-business owner checking his phone while packing customer orders",
}

export const onboardingSteps = [
  {
    title: "Set up your account",
    description:
      "Create a merchant workspace and provide your business details for review.",
  },
  {
    title: "Configure your payment flow",
    description:
      "Choose the payment tools and methods available for your account.",
  },
  {
    title: "Manage activity",
    description:
      "Follow payment status and review your merchant activity in PayPulse.",
  },
]

export const securityPoints: IconCard[] = [
  {
    title: "Verified-device sign-in",
    description:
      "Verify new devices by email before they can access your merchant workspace.",
    icon: MailCheck,
  },
  {
    title: "MPIN on every transfer",
    description:
      "Your four-digit MPIN is required to sign in and to approve each outgoing transfer.",
    icon: KeyRound,
  },
  {
    title: "Biometrics on Android",
    description:
      "Turn on fingerprint or face sign-in on supported devices. Your MPIN itself is never stored.",
    icon: Fingerprint,
  },
]

export const downloadLinks = {
  apk: { href: APP_ROUTES.androidLiveApk, label: "Download PayPulse Live APK", download: "paypulse-live.apk" },
  play: { href: APP_ROUTES.androidAppListing, label: "Join Google Play testing", external: true },
  signIn: { href: APP_ROUTES.merchantSignIn, label: "Already have an account? Sign in" },
} satisfies Record<string, LinkItem>

export const footerColumns: { title: string; links: LinkItem[] }[] = [
  {
    title: "Product",
    links: [
      ...navigationLinks,
      { href: "#security", label: "Security" },
    ],
  },
  {
    title: "Get started",
    links: [
      { href: APP_ROUTES.merchantSignIn, label: "Merchant sign-in" },
      downloadLinks.apk,
      { href: APP_ROUTES.androidAppListing, label: "Google Play testing", external: true },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: APP_ROUTES.privacy, label: "Privacy" },
      { href: APP_ROUTES.terms, label: "Terms" },
      { href: APP_ROUTES.contact, label: "Contact" },
    ],
  },
]
