import {
  useCallback,
  useEffect,
  lazy,
  useRef,
  useState,
} from "react"
import { Capacitor } from "@capacitor/core"
import "./merchant-verification.css"
import { App as CapacitorApp } from "@capacitor/app"
import { PushNotifications } from "@capacitor/push-notifications"
import {
  AlertCircle,
  Bell,
  ChevronDown,
  LoaderCircle,
  Lock,
  ShieldCheck,
  X,
} from "lucide-react"
import {
  ApiError,
  clearSession,
  getMerchantDashboard,
  getMerchantActivityPage,
  getMerchantNotificationInbox,
  getMerchantSecurityStatus,
  getSession,
  isBackendConfigured,
  isPaymentEnvironmentConfigured,
  registerPushDevice,
  registerBiometricCredential,
  removeBiometricCredential,
  removePushDevice,
  SESSION_EXPIRED_EVENT,
  getMerchantAccess,
  setPaymentEnvironment,
  type DashboardData,
  type MerchantSecurityStatus,
  type MerchantAccess,
  type Session,
  type PaymentEnvironment,
  type Transaction,
} from "./lib/swiftpay"
import type { TransferQrDetails } from "./lib/transferQr"
import ScreenTitle from "./ScreenTitle"
import { getMerchantScreenTitle } from "./lib/screenTitles"
import MerchantDownlineView from "./MerchantDownlineView"
import PullToRefreshIndicator from "./PullToRefreshIndicator"
import { usePullToRefresh } from "./usePullToRefresh"
import { AllAccessView, MerchantProfileView } from "./MerchantFeaturePages"
import {
  createBiometricSecret,
  deleteBiometricSecret,
  hasBiometricLogin,
  isBiometricLoginAvailable,
  markBiometricLoginDisabled,
  markBiometricLoginEnabled,
  markBiometricOfferDismissed,
  storeBiometricSecret,
  supportsBiometricLogin,
  wasBiometricOfferDismissed,
} from "./lib/biometric"
import LegalPage, { supportEmail } from "./LegalPages"
import { type AppViewRoute } from "./lib/routes"
import { KybSetupPanel } from "./MerchantSetup"
import { Brand, Button, IconButton } from "./AppPrimitives"
import AppNavigation, { type AppTab } from "./AppNavigation"
import AccessibleDialog from "./AccessibleDialog"
import { DashboardLoading } from "./MerchantDashboardPrimitives"
import MerchantHomeDashboard from "./MerchantHomeDashboard"
import { MainnetUsdtWallet } from "./MainnetUsdtWallet"
import { compareAppVersions, getPushReceivePermission } from "./merchantAppUtils"
import { findAndroidApk } from "./lib/androidReleaseAssets"
import { BiometricEnrollmentPrompt, SecuritySetupScreen } from "./MerchantSecurityPrompts"
import { PaymentLinkSheet } from "./PaymentLinkSheet"
import { PaymentSheet } from "./PaymentSheet"
import { ProfileInfoPage } from "./ProfileInfoPage"
import { ScannerSheet } from "./ScannerSheet"
import { TransactionSheet } from "./TransactionSheet"
import { TransferSheet } from "./TransferSheet"
import { TransfersView } from "./TransfersView"
import { UpdateAvailablePrompt } from "./UpdateAvailablePrompt"
import { WalletBalancePanel, WalletFloatingBalanceCard } from "./WalletBalance"

const Checkout = lazy(() => import("./Checkout"))
const UsdtPaymentPage = lazy(() => import("./UsdtPaymentPage"))
const CustomerPortal = lazy(() => import("./CustomerPortal"))
const MerchantSignIn = lazy(() => import("./MerchantSignIn"))
const OperationsSignIn = lazy(() => import("./OperationsSignIn"))
const MerchantNotificationInbox = lazy(
  () => import("./MerchantNotificationInbox"),
)
const WalletScreen = lazy(() => import("./WalletScreen"))
const SuperAdminConsole = lazy(() =>
  import("./SuperAdminConsole").then(({ SuperAdminConsole }) => ({
    default: SuperAdminConsole,
  })),
)

export default function App({ route }: { route: AppViewRoute }) {
  const isUsdtPaymentPage = route.type === "usdt-payment"
  const checkoutCode = route.type === "checkout" ? route.code : ""
  const isAdminConsole = route.type === "admin"
  const isCustomerPortal = route.type === "customer"
  const isDashboard = route.type === "merchant-dashboard"
  const [session, setSession] = useState<Session | null>(() =>
    isDashboard || isAdminConsole || isCustomerPortal ? getSession() : null,
  )
  const [data, setData] = useState<DashboardData | null>(null)
  const [securityStatus, setSecurityStatus] =
    useState<MerchantSecurityStatus | null>(null)
  const [merchantAccess, setMerchantAccess] =
    useState<MerchantAccess | null>(null)
  const [activeTab, setActiveTab] = useState<AppTab>("Home")
  const [walletSubscreen, setWalletSubscreen] =
    useState<"overview" | "usdt" | "unsettled-balance">("overview")
  const [profileSection, setProfileSection] = useState("")
  const [allAccessPage, setAllAccessPage] = useState(false)
  const [pushPermission, setPushPermission] = useState("prompt")
  const [pushRegistrationState, setPushRegistrationState] =
    useState<"idle" | "registering" | "registered" | "error">("idle")
  const [pushError, setPushError] = useState("")
  const [biometricAvailable, setBiometricAvailable] = useState(false)
  const [biometricEnabled, setBiometricEnabled] = useState(false)
  const [biometricOfferEmail, setBiometricOfferEmail] = useState("")
  const [biometricBusy, setBiometricBusy] = useState(false)
  const [biometricError, setBiometricError] = useState("")
  const pushTokenRef = useRef("")
  const biometricOfferPendingRef = useRef(false)
  const [showPayment, setShowPayment] = useState(false)
  const [showTransfer, setShowTransfer] = useState(false)
  const [showScanner, setShowScanner] = useState(false)
  const [transferQrPrefill, setTransferQrPrefill] =
    useState<TransferQrDetails | undefined>()
  const [showPaymentLink, setShowPaymentLink] = useState(false)
  const [showNotifications, setShowNotifications] = useState(false)
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0)
  const [selectedTransaction, setSelectedTransaction] =
    useState<Transaction | null>(null)
  const [updateAvailable, setUpdateAvailable] = useState<{
    version: string
    downloadUrl: string
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [switchingEnvironment, setSwitchingEnvironment] = useState(false)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const {
    handlers: pullRefreshHandlers,
    isRefreshing: pullRefreshing,
    pullDistance,
  } = usePullToRefresh({
    disabled: loading,
    onRefresh: async () => {
      setRefreshVersion((version) => version + 1)
      await loadDashboard()
    },
  })
  const [error, setError] = useState("")
  const dismissedUpdateVersionRef = useRef("")

  useEffect(() => {
    if (session?.role !== "super_admin") return

    function expireAdminSession() {
      clearSession()
      setSession(null)
    }

    const remainingMs = session.expiresAt - Date.now()
    if (remainingMs <= 0) {
      expireAdminSession()
      return
    }
    const timeout = window.setTimeout(expireAdminSession, remainingMs)
    window.addEventListener(SESSION_EXPIRED_EVENT, expireAdminSession)
    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener(SESSION_EXPIRED_EVENT, expireAdminSession)
    }
  }, [session?.expiresAt, session?.role])

  useEffect(() => {
    if (Capacitor.getPlatform() !== "android") return
    let active = true
    let lastCheckAt = 0
    let retryTimer = 0
    let requestController: AbortController | null = null

    async function checkForUpdate() {
      if (
        !active ||
        !navigator.onLine ||
        Date.now() - lastCheckAt < 5 * 60 * 1000
      )
        return
      lastCheckAt = Date.now()
      requestController = new AbortController()
      try {
        const appInfo = await CapacitorApp.getInfo()
        if (appInfo.id !== "com.paypulse.merchant") return
        const response = await fetch(
          "https://api.github.com/repos/paypulse1/PayPulse/releases?per_page=100",
          {
            headers: { Accept: "application/vnd.github+json" },
            cache: "no-store",
            signal: requestController.signal,
          },
        )
        if (!response.ok)
          throw new Error(`Release check failed (${response.status}).`)
        const releases = (await response.json()) as {
          tag_name?: string
          draft?: boolean
          prerelease?: boolean
          assets?: {
            name?: string
            browser_download_url?: string
          }[]
        }[]
        const release = releases.find(
          (candidate) =>
            !candidate.draft &&
            !candidate.prerelease &&
            /^android-v\d+\.\d+\.\d+$/.test(candidate.tag_name || "") &&
            findAndroidApk(candidate.assets, false),
        )
        const versionMatch = /^android-v(\d+\.\d+\.\d+)$/.exec(
          release?.tag_name || "",
        )
        const apk = findAndroidApk(release?.assets, false)
        if (!active || !versionMatch || !apk?.browser_download_url) return
        const downloadUrl = new URL(apk.browser_download_url)
        if (
          downloadUrl.protocol !== "https:" ||
          downloadUrl.hostname !== "github.com"
        ) {
          throw new Error("The latest APK release has an invalid download URL.")
        }
        const latestVersion = versionMatch[1]
        if (
          compareAppVersions(latestVersion, appInfo.version) > 0 &&
          dismissedUpdateVersionRef.current !== latestVersion
        ) {
          setUpdateAvailable({
            version: latestVersion,
            downloadUrl: downloadUrl.toString(),
          })
        }
      } catch (checkError) {
        if (
          active &&
          !(
            checkError instanceof DOMException &&
            checkError.name === "AbortError"
          )
        ) {
          console.warn("Could not check for an Android app update", checkError)
        }
      }
    }

    const handleOnline = () => {
      window.clearTimeout(retryTimer)
      retryTimer = window.setTimeout(() => {
        lastCheckAt = 0
        void checkForUpdate()
      }, 500)
    }
    const handleOffline = () => requestController?.abort()

    void checkForUpdate()
    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)
    return () => {
      active = false
      window.clearTimeout(retryTimer)
      requestController?.abort()
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
    }
  }, [])

  const enablePushNotifications = useCallback(async () => {
    if (Capacitor.getPlatform() !== "android") {
      setPushPermission("unavailable")
      return
    }
    setPushError("")
    setPushRegistrationState("registering")
    try {
      if (!Capacitor.isPluginAvailable("PushNotifications")) {
        throw new Error(
          "Push notifications are unavailable in this app build. Update PayPulse and try again.",
        )
      }
      let permission = getPushReceivePermission(
        await PushNotifications.checkPermissions(),
      )
      if (permission === "denied") {
        setPushPermission("denied")
        setPushRegistrationState("idle")
        setPushError(
          "Notifications are blocked for PayPulse. Enable them in Android Settings > Apps > PayPulse > Notifications.",
        )
        return
      }
      if (permission !== "granted")
        permission = getPushReceivePermission(
          await PushNotifications.requestPermissions(),
        )
      setPushPermission(permission)
      if (permission !== "granted") {
        setPushRegistrationState("idle")
        setPushError(
          "Allow notifications to receive transaction alerts on this device.",
        )
        return
      }
      await PushNotifications.createChannel({
        id: "drpay-transactions",
        name: "Transaction alerts",
        description: "Successful incoming payments and outgoing transfers",
        importance: 4,
        visibility: 0,
        vibration: true,
      })
      await PushNotifications.register()
    } catch (requestError) {
      setPushRegistrationState("error")
      setPushError(
        requestError instanceof Error
          ? requestError.message
          : "Push notification setup failed.",
      )
    }
  }, [])

  function handleMerchantAuthenticated(nextSession: Session) {
    biometricOfferPendingRef.current = true
    setBiometricOfferEmail("")
    setBiometricError("")
    setMerchantAccess(null)
    setData(null)
    setSecurityStatus(null)
    setSession(nextSession)
  }

  function dismissBiometricOffer() {
    if (biometricOfferEmail) markBiometricOfferDismissed(biometricOfferEmail)
    setBiometricOfferEmail("")
    setBiometricError("")
  }

  async function enableBiometricSignIn() {
    if (!session || session.role !== "merchant") return
    setBiometricBusy(true)
    setBiometricError("")
    const secret = createBiometricSecret()
    let localCredentialStored = false
    try {
      await storeBiometricSecret(session.email, secret)
      localCredentialStored = true
      await registerBiometricCredential(secret)
      markBiometricLoginEnabled(session.email)
      setBiometricEnabled(true)
      setBiometricOfferEmail("")
    } catch (requestError) {
      if (localCredentialStored) {
        try {
          await deleteBiometricSecret(session.email)
        } catch (cleanupError) {
          console.error(
            "Could not remove incomplete biometric credential",
            cleanupError,
          )
        }
      }
      setBiometricError(
        requestError instanceof Error
          ? requestError.message
          : "Could not enable biometric sign-in.",
      )
    } finally {
      setBiometricBusy(false)
    }
  }

  async function disableBiometricSignIn() {
    if (!session || session.role !== "merchant") return
    setBiometricBusy(true)
    setBiometricError("")
    try {
      await removeBiometricCredential()
      markBiometricLoginDisabled(session.email)
      setBiometricEnabled(false)
      try {
        await deleteBiometricSecret(session.email)
      } catch (cleanupError) {
        console.error(
          "Biometric credential was revoked, but local cleanup failed",
          cleanupError,
        )
        setBiometricError(
          "Biometric sign-in is disabled on the server, but this device could not remove its saved key.",
        )
      }
    } catch (requestError) {
      setBiometricError(
        requestError instanceof Error
          ? requestError.message
          : "Could not disable biometric sign-in.",
      )
    } finally {
      setBiometricBusy(false)
    }
  }

  useEffect(() => {
    if (
      !session ||
      session.role !== "merchant" ||
      !isDashboard ||
      merchantAccess?.accessLevel !== "full" ||
      !supportsBiometricLogin()
    ) {
      setBiometricAvailable(false)
      setBiometricEnabled(false)
      return
    }
    let active = true
    const enabled = hasBiometricLogin(session.email)
    setBiometricEnabled(enabled)
    void isBiometricLoginAvailable()
      .then((available) => {
        if (!active) return
        setBiometricAvailable(available)
        if (biometricOfferPendingRef.current) {
          biometricOfferPendingRef.current = false
          if (
            available &&
            !enabled &&
            !wasBiometricOfferDismissed(session.email)
          ) {
            setBiometricOfferEmail(session.email)
          }
        }
      })
      .catch((requestError: unknown) => {
        if (!active) return
        biometricOfferPendingRef.current = false
        setBiometricAvailable(false)
        setBiometricError(
          requestError instanceof Error
            ? requestError.message
            : "Could not check biometric availability on this device.",
        )
        console.error(
          "Could not check native biometric availability",
          requestError,
        )
      })
    return () => {
      active = false
    }
  }, [session?.email, session?.role, isDashboard, merchantAccess?.accessLevel])

  async function loadDashboard() {
    if (!session) return
    setLoading(true)
    setError("")
    if (session.role === "merchant") {
      try {
        const access = await getMerchantAccess()
        setMerchantAccess(access)
        if (access.accessLevel === "restricted") {
          setData(null)
          setSecurityStatus(null)
          setLoading(false)
          return
        }
      } catch (accessError) {
        setData(null)
        setSecurityStatus(null)
        setError(
          accessError instanceof Error
            ? accessError.message
            : "Merchant access status could not be loaded.",
        )
        if (accessError instanceof ApiError && accessError.status === 401) {
          setSession(null)
        }
        setLoading(false)
        return
      }
    } else {
      setMerchantAccess(null)
    }
    const [dashboardResult, securityResult] = await Promise.allSettled([
      getMerchantDashboard(),
      getMerchantSecurityStatus(),
    ])

    if (securityResult.status === "fulfilled") {
      setSecurityStatus(securityResult.value)
    } else {
      setSecurityStatus(null)
      const securityError = securityResult.reason
      setError(
        securityError instanceof Error
          ? `Security settings could not be loaded: ${securityError.message}`
          : "Security settings could not be loaded.",
      )
      if (securityError instanceof ApiError && securityError.status === 401) {
        setSession(null)
      }
    }

    if (dashboardResult.status === "fulfilled") {
      setData(dashboardResult.value)
    } else {
      const dashboardError = dashboardResult.reason
      setError(
        dashboardError instanceof Error
          ? dashboardError.message
          : "Could not load your wallet",
      )
      if (dashboardError instanceof ApiError && dashboardError.status === 401) {
        setSession(null)
      }
    }

    setLoading(false)
  }

  useEffect(() => {
    if (!isDashboard || isAdminConsole) return
    void loadDashboard()
    // Session changes are the intended refresh boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, isDashboard])

  useEffect(() => {
    if (
      !session ||
      session.role !== "merchant" ||
      !isDashboard ||
      merchantAccess?.accessLevel !== "full"
    ) {
      setUnreadNotificationCount(0)
      return
    }
    let active = true
    let requestPending = false
    async function refreshUnreadCount() {
      if (!active || requestPending || document.visibilityState === "hidden")
        return
      requestPending = true
      try {
        const page = await getMerchantNotificationInbox({ limit: 1 })
        if (active) setUnreadNotificationCount(page.unreadCount)
      } catch (requestError) {
        console.warn("Could not load merchant notification count", requestError)
      } finally {
        requestPending = false
      }
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") void refreshUnreadCount()
    }
    void refreshUnreadCount()
    const pollId = window.setInterval(() => void refreshUnreadCount(), 30_000)
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      active = false
      window.clearInterval(pollId)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [session, isDashboard, merchantAccess?.accessLevel])

  useEffect(() => {
    if (
      !session ||
      !isDashboard ||
      Capacitor.getPlatform() !== "android" ||
      (session.role === "merchant" && merchantAccess?.accessLevel !== "full")
    ) {
      if (Capacitor.getPlatform() !== "android") {
        setPushPermission("unavailable")
        setPushRegistrationState("idle")
      }
      return
    }
    let active = true
    const listeners: { remove: () => Promise<void> }[] = []
    async function registerDevice() {
      setPushRegistrationState("idle")
      setPushError("")
      try {
        if (!Capacitor.isPluginAvailable("PushNotifications")) {
          throw new Error(
            "Push notifications are unavailable in this app build. Update PayPulse and try again.",
          )
        }
        listeners.push(
          await PushNotifications.addListener("registration", ({ value }) => {
            if (!active || !getSession()) return
            pushTokenRef.current = value
            setPushRegistrationState("registering")
            void CapacitorApp.getInfo()
              .then(({ id }) => registerPushDevice(value, id))
              .then(() => {
                if (active) {
                  setPushRegistrationState("registered")
                  setPushError("")
                }
              })
              .catch((requestError: unknown) => {
                if (active) {
                  setPushRegistrationState("error")
                  setPushError(
                    requestError instanceof Error
                      ? requestError.message
                      : "Could not register this device for push notifications.",
                  )
                }
              })
          }),
        )
        listeners.push(
          await PushNotifications.addListener(
            "registrationError",
            (registrationError) => {
              if (active) {
                setPushRegistrationState("error")
                setPushError(
                  registrationError.error ||
                    "Firebase push registration failed. Check the Android Firebase app configuration.",
                )
              }
            },
          ),
        )
        const permission = getPushReceivePermission(
          await PushNotifications.checkPermissions(),
        )
        if (!active) return
        setPushPermission(permission)
        if (permission === "granted") await enablePushNotifications()
      } catch (requestError) {
        if (active) {
          setPushRegistrationState("error")
          setPushError(
            requestError instanceof Error
              ? requestError.message
              : "Push notification setup failed.",
          )
        }
      }
    }
    void registerDevice()
    return () => {
      active = false
      for (const listener of listeners) void listener.remove()
    }
  }, [
    session?.email,
    isDashboard,
    enablePushNotifications,
    merchantAccess?.accessLevel,
  ])

  async function signOut(): Promise<void> {
    const cleanupTasks: Promise<unknown>[] = []
    if (pushTokenRef.current) {
      const pushToken = pushTokenRef.current
      pushTokenRef.current = ""
      cleanupTasks.push(
        removePushDevice(pushToken).catch((requestError: unknown) => {
          console.error(
            "Could not remove signed-out device push token",
            requestError,
          )
        }),
      )
    }
    if (Capacitor.getPlatform() === "android") {
      cleanupTasks.push(
        PushNotifications.unregister().catch((requestError: unknown) => {
          console.error(
            "Could not unregister signed-out device push notifications",
            requestError,
          )
        }),
      )
    }
    clearSession()
    setPushRegistrationState("idle")
    setPushError("")
    setSession(null)
    setData(null)
    setSecurityStatus(null)
    setMerchantAccess(null)
    setBiometricOfferEmail("")
    setBiometricError("")
    biometricOfferPendingRef.current = false
    setProfileSection("")
    setActiveTab("Home")
    await Promise.all(cleanupTasks)
  }

  async function switchPaymentEnvironment() {
    if (!data || switchingEnvironment) return
    const currentEnvironment = data.paymentEnvironment
    const nextEnvironment: PaymentEnvironment =
      currentEnvironment === "production" ? "sandbox" : "production"
    const nextLabel = nextEnvironment === "production" ? "Live" : "Sandbox"
    if (!isPaymentEnvironmentConfigured(nextEnvironment)) return
    const liveWarning =
      nextEnvironment === "production"
        ? "\nLive transactions use real funds."
        : ""
    if (
      !window.confirm(
        `Switch to ${nextLabel}? Your current session will be kept for when you switch back.${liveWarning}`,
      )
    )
      return
    setSwitchingEnvironment(true)
    try {
      setPaymentEnvironment(nextEnvironment)
      window.location.reload()
    } catch (switchError) {
      window.alert(
        switchError instanceof Error
          ? switchError.message
          : "Could not switch environments.",
      )
      setSwitchingEnvironment(false)
    }
  }

  async function exportActivity(fromDate = "", toDate = "") {
    if (!data) return
    try {
      const transactions: Transaction[] = []
      const pageSize = 100
      for (let offset = 0; offset <= 100_000; offset += pageSize) {
        const page = await getMerchantActivityPage({
          limit: pageSize,
          offset,
          from: fromDate,
          to: toDate,
        })
        if (offset === 100_000 && page.length) {
          throw new Error("Statement exceeds the 100,000-record export limit.")
        }
        transactions.push(...page)
        if (page.length < pageSize) break
      }
      const csvCell = (value: string | number) => {
        if (typeof value === "number")
          return Number.isFinite(value) ? String(value) : ""
        const text = String(value)
        const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text
        return `"${safeText.replace(/"/g, '""')}"`
      }
      const rows = transactions.map((item) => {
        const ledgerImpact = item.walletAmount ?? item.numericAmount
        const platformFee =
          item.numericAmount > 0 && typeof item.walletAmount === "number"
            ? Math.max(0, item.numericAmount - item.walletAmount)
            : 0
        return [
          item.date,
          item.reference,
          item.description,
          item.channel,
          item.rawStatus,
          item.numericAmount,
          ledgerImpact,
          platformFee,
        ]
          .map(csvCell)
          .join(",")
      })
      const blob = new Blob(
        [
          [
            [
              "Date",
              "Reference",
              "Description",
              "Channel",
              "Status",
              "Gross amount PHP",
              "Merchant ledger impact PHP",
              "Platform fee PHP",
            ].join(","),
            ...rows,
          ].join("\n"),
        ],
        { type: "text/csv" },
      )
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `paypulse-activity-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : "Could not download the full wallet statement.",
      )
    }
  }

  function dismissUpdatePrompt() {
    if (!updateAvailable) return
    dismissedUpdateVersionRef.current = updateAvailable.version
    setUpdateAvailable(null)
  }

  if (isUsdtPaymentPage) return <UsdtPaymentPage />
  if (checkoutCode) return <Checkout code={checkoutCode} />
  if (route.type === "legal") return <LegalPage page={route.page} />

  if (!isBackendConfigured()) {
    return (
      <>
        <main className="auth-screen">
          <div className="auth-brand">
            <Brand />
          </div>
          <section className="auth-card">
            <span className="auth-mark">
              <AlertCircle size={27} />
            </span>
            <span className="eyebrow">LIVE PAYMENTS DISABLED</span>
            <h1>Backend connection required</h1>
            <p>
              {isCustomerPortal
                ? "PayPulse is not connected to a customer backend. Payment history is unavailable until the backend is configured."
                : "PayPulse is not connected to a merchant backend. Wallet balances, sign-in, collections, and transfers are unavailable until the backend is configured."}
            </p>
            <div className="inline-error">
              <Lock size={15} />
              No simulated balances or transactions are shown.
            </div>
          </section>
        </main>
        {updateAvailable && (
          <UpdateAvailablePrompt
            {...updateAvailable}
            onDismiss={dismissUpdatePrompt}
          />
        )}
      </>
    )
  }

  if (isAdminConsole) {
    if (!session) return <OperationsSignIn onAuthenticated={setSession} />
    if (
      !["super_admin", "finance", "compliance", "auditor"].includes(
        session.role,
      )
    ) {
      return (
        <main className="auth-screen">
          <div className="auth-brand">
            <Brand />
          </div>
          <section className="auth-card">
            <span className="auth-mark">
              <Lock size={25} />
            </span>
            <span className="eyebrow">ACCESS DENIED</span>
            <h1>Restricted access</h1>
            <p>This account cannot access this area.</p>
            <Button variant="secondary" onClick={signOut}>
              Sign out
            </Button>
          </section>
        </main>
      )
    }
    return <SuperAdminConsole session={session} onSignOut={signOut} />
  }

  if (isCustomerPortal) {
    return (
      <CustomerPortal
        session={session}
        onAuthenticated={setSession}
        onSignOut={signOut}
      />
    )
  }

  if (session?.role === "customer") {
    return (
      <main className="auth-screen">
        <div className="auth-brand">
          <Brand />
        </div>
        <section className="auth-card">
          <span className="auth-mark">
            <Lock size={25} />
          </span>
          <span className="eyebrow">ACCESS DENIED</span>
          <h1>Customer session</h1>
          <p>Customer accounts cannot access the merchant workspace.</p>
          <Button variant="secondary" onClick={signOut}>
            Sign out
          </Button>
        </section>
      </main>
    )
  }

  if (switchingEnvironment) {
    return (
      <main className="auth-screen" aria-live="polite">
        <span className="auth-mark">
          <LoaderCircle size={25} className="spin" />
        </span>
        <h1>Switching environments</h1>
        <p>Signing out before connecting to the selected environment.</p>
      </main>
    )
  }

  if (!session) {
    return (
      <>
        <MerchantSignIn onAuthenticated={handleMerchantAuthenticated} />
        {updateAvailable && (
          <UpdateAvailablePrompt
            {...updateAvailable}
            onDismiss={dismissUpdatePrompt}
          />
        )}
      </>
    )
  }

  if (
    session.role === "merchant" &&
    merchantAccess?.accessLevel === "restricted"
  ) {
    return (
      <>
        <main className="merchant-verification-portal">
          <div className="merchant-verification-card">
            <span className="merchant-verification-icon">
              <ShieldCheck size={26} />
            </span>
            <p className="eyebrow">MERCHANT VERIFICATION</p>
            <h1>Complete your business verification</h1>
            <p>
              Your merchant workspace is limited while PayPulse reviews your
              application. Payments, transfers, withdrawals, and API access
              become available after KYB approval and account activation.
            </p>
            <div className="merchant-verification-status">
              <span>Application status</span>
              <strong>
                {merchantAccess.kybStatus === "APPROVED" &&
                merchantAccess.accountStatus === "pending"
                  ? "Approved · awaiting activation"
                  : merchantAccess.kybStatus.replace(/_/g, " ")}
              </strong>
            </div>
            {merchantAccess.reviewNotes && (
              <div className="merchant-verification-notes">
                <strong>Review notes</strong>
                <p>{merchantAccess.reviewNotes}</p>
              </div>
            )}
            <KybSetupPanel refreshVersion={refreshVersion} />
            <a
              className="merchant-verification-support"
              href={`mailto:${supportEmail}?subject=${encodeURIComponent("Merchant verification status")}`}
            >
              Need help? Contact {supportEmail}
            </a>
            <div className="merchant-verification-actions">
              <Button
                variant="secondary"
                disabled={loading}
                onClick={() => void loadDashboard()}
              >
                {loading ? "Checking status…" : "Recheck access"}
              </Button>
              <Button variant="quiet" onClick={signOut}>
                Sign out
              </Button>
            </div>
          </div>
        </main>
        {updateAvailable && (
          <UpdateAvailablePrompt
            {...updateAvailable}
            onDismiss={dismissUpdatePrompt}
          />
        )}
      </>
    )
  }

  if (
    session.role === "merchant" &&
    securityStatus &&
    !securityStatus.pinConfigured
  ) {
    return (
      <>
        <SecuritySetupScreen
          initialStatus={securityStatus}
          onComplete={setSecurityStatus}
          onSignOut={signOut}
        />
        {updateAvailable && (
          <UpdateAvailablePrompt
            {...updateAvailable}
            onDismiss={dismissUpdatePrompt}
          />
        )}
      </>
    )
  }

  if (!data && session && (loading || !error)) {
    return (
      <>
        <DashboardLoading />
        {updateAvailable && (
          <UpdateAvailablePrompt
            {...updateAvailable}
            onDismiss={dismissUpdatePrompt}
          />
        )}
      </>
    )
  }

  if (!data) {
    return (
      <>
        <main
          className="dashboard-error-screen error-screen"
          role="alert"
          {...pullRefreshHandlers}
        >
          <PullToRefreshIndicator
            distance={pullDistance}
            refreshing={pullRefreshing}
          />
          <p className="profile-info-note">Pull down to try again.</p>
          <AlertCircle size={28} />
          <h1>Wallet unavailable</h1>
          <p>{error || "We couldn’t load your merchant wallet."}</p>
          <Button variant="quiet" onClick={signOut}>
            Sign out
          </Button>
        </main>
        {updateAvailable && (
          <UpdateAvailablePrompt
            {...updateAvailable}
            onDismiss={dismissUpdatePrompt}
          />
        )}
      </>
    )
  }

  return (
    <div className="app-stage">
      <main className="mobile-app">
        <header className="app-header">
          <Brand />
          {profileSection && (
            <ScreenTitle
              title={getMerchantScreenTitle({
                profileSection,
                allAccessPage,
                activeTab,
                walletSubscreen,
              })}
              className="app-header-title"
            />
          )}
          <div className="header-actions">
            {session.role === "merchant" && (
              <button
                type="button"
                className="environment-switch"
                data-environment={data.paymentEnvironment}
                aria-label={`Switch to ${
                  data.paymentEnvironment === "production" ? "Sandbox" : "Live"
                }`}
                title={
                  isPaymentEnvironmentConfigured(
                    data.paymentEnvironment === "production"
                      ? "sandbox"
                      : "production",
                  )
                    ? `Current environment: ${
                        data.paymentEnvironment === "production"
                          ? "Live"
                          : "Sandbox"
                      }. Switch environment`
                    : "The other environment is not configured for this app."
                }
                disabled={
                  switchingEnvironment ||
                  !isPaymentEnvironmentConfigured(
                    data.paymentEnvironment === "production"
                      ? "sandbox"
                      : "production",
                  )
                }
                onClick={() => void switchPaymentEnvironment()}
              >
                {data.paymentEnvironment === "production" ? "Live" : "Sandbox"}
                <ChevronDown size={13} aria-hidden="true" />
              </button>
            )}
            <IconButton
              label={`Notifications${
                unreadNotificationCount
                  ? `, ${unreadNotificationCount} unread`
                  : ""
              }`}
              onClick={() => setShowNotifications(true)}
            >
              <Bell size={19} />
              {unreadNotificationCount > 0 && (
                <span className="notification-dot notification-count">
                  {unreadNotificationCount > 99
                    ? "99+"
                    : unreadNotificationCount}
                </span>
              )}
            </IconButton>
          </div>
        </header>

        <div className="app-scroll" {...pullRefreshHandlers}>
          <PullToRefreshIndicator
            distance={pullDistance}
            refreshing={pullRefreshing}
          />
          {!profileSection &&
            !allAccessPage &&
            walletSubscreen === "overview" && (
              <header
                className={`workspace-page-heading ${
                  activeTab === "Home" ? "workspace-page-heading-home" : ""
                }`.trim()}
              >
                <span className="eyebrow">
                  {data.paymentEnvironment === "production"
                    ? "LIVE WORKSPACE"
                    : "SANDBOX WORKSPACE"}
                </span>
                <ScreenTitle
                  title={activeTab === "Profile" ? "Your profile" : activeTab}
                />
              </header>
            )}
          {error && (
            <div className="data-warning">
              <AlertCircle size={15} />
              {error}
              <span>Pull down to try again.</span>
            </div>
          )}
          <div
            key={activeTab}
            className="page-transition"
            role="region"
            aria-label={`${
              activeTab === "Wallet" && walletSubscreen !== "overview"
                ? walletSubscreen === "usdt"
                  ? "USDT"
                  : "Pendings"
                : activeTab
            } page`}
          >
            {activeTab === "Home" && !allAccessPage && (
              <MerchantHomeDashboard
                data={data}
                refreshVersion={refreshVersion}
                onRequestPayment={() => setShowPayment(true)}
                onTransfer={() => setShowTransfer(true)}
                onScan={() => setShowScanner(true)}
                onActivity={() => {
                  setWalletSubscreen("overview")
                  setActiveTab("Wallet")
                }}
                onTransaction={setSelectedTransaction}
              />
            )}
            {activeTab === "Wallet" && (
              <WalletScreen
                data={data}
                refreshVersion={refreshVersion}
                merchantEmail={session?.email ?? ""}
                biometricEnabled={biometricEnabled}
                onInvoicePaid={() => {
                  setRefreshVersion((version) => version + 1)
                  void loadDashboard()
                }}
                onWithdraw={() => setShowTransfer(true)}
                onTransaction={setSelectedTransaction}
                onExportActivity={(fromDate, toDate) =>
                  void exportActivity(fromDate, toDate)
                }
                subscreen={walletSubscreen}
                onOpenSubscreen={(subscreen) => setWalletSubscreen(subscreen)}
                onCloseSubscreen={() => setWalletSubscreen("overview")}
                renderBalancePanel={(props) => (
                  <WalletBalancePanel {...props} />
                )}
                renderUsdtWallet={(version) => (
                  <MainnetUsdtWallet refreshVersion={version} />
                )}
                renderUnsettledBalanceCard={(props) => (
                  <WalletFloatingBalanceCard {...props} />
                )}
              />
            )}
            {activeTab === "Transfer" && (
              <TransfersView
                data={data}
                onTransfer={() => setShowTransfer(true)}
                onTransaction={setSelectedTransaction}
              />
            )}
            {(activeTab === "Profile" ||
              (activeTab === "Home" && allAccessPage)) &&
              (profileSection ? (
                profileSection === "Merchant downline" ? (
                  <MerchantDownlineView refreshVersion={refreshVersion} />
                ) : (
                  <ProfileInfoPage
                    title={profileSection}
                    backLabel={allAccessPage ? "All access" : "Profile"}
                    session={session}
                    data={data}
                    refreshVersion={refreshVersion}
                    securityStatus={securityStatus}
                    notificationPermission={pushPermission}
                    pushRegistrationState={pushRegistrationState}
                    pushError={pushError}
                    biometricAvailable={biometricAvailable}
                    biometricEnabled={biometricEnabled}
                    biometricBusy={biometricBusy}
                    biometricError={biometricError}
                    onClose={() => setProfileSection("")}
                    onExport={exportActivity}
                    onEnablePush={() => void enablePushNotifications()}
                    onEnableBiometric={() => void enableBiometricSignIn()}
                    onDisableBiometric={() => void disableBiometricSignIn()}
                  />
                )
              ) : allAccessPage ? (
                <AllAccessView
                  data={data}
                  onPaymentLink={() => setShowPaymentLink(true)}
                  onInfo={setProfileSection}
                  onSignOut={signOut}
                  onClose={() => setAllAccessPage(false)}
                  onNavigate={(tab) => {
                    setWalletSubscreen("overview")
                    setAllAccessPage(false)
                    setActiveTab(tab)
                  }}
                  onCollect={() => setShowPayment(true)}
                />
              ) : (
                <MerchantProfileView
                  session={session}
                  onInfo={setProfileSection}
                  onAllAccess={() => {
                    setProfileSection("")
                    setAllAccessPage(true)
                  }}
                  onSignOut={signOut}
                />
              ))}
          </div>
        </div>

        <AppNavigation
          activeTab={activeTab}
          onNavigate={(tab) => {
            setWalletSubscreen("overview")
            setProfileSection("")
            setAllAccessPage(false)
            setActiveTab(tab)
          }}
          onCollect={() => setShowPayment(true)}
        />
      </main>

      {showPayment && (
        <PaymentSheet
          onClose={() => {
            setShowPayment(false)
            void loadDashboard()
          }}
        />
      )}
      {showTransfer && (
        <TransferSheet
          balance={data.balance}
          transferFeeFixed={data.transferFeeFixed}
          merchantEmail={session?.email ?? ""}
          biometricEnabled={biometricEnabled}
          initialValues={transferQrPrefill}
          onClose={() => {
            setShowTransfer(false)
            setTransferQrPrefill(undefined)
          }}
          onComplete={loadDashboard}
        />
      )}
      {showScanner && (
        <ScannerSheet
          balance={data.balance}
          transferFeeFixed={data.transferFeeFixed}
          merchantEmail={session?.email ?? ""}
          biometricEnabled={biometricEnabled}
          onComplete={loadDashboard}
          onClose={() => setShowScanner(false)}
          onTransferQr={(details) => {
            setTransferQrPrefill(details)
            setShowScanner(false)
            setShowTransfer(true)
          }}
        />
      )}
      {showPaymentLink && (
        <PaymentLinkSheet
          onClose={() => {
            setShowPaymentLink(false)
            void loadDashboard()
          }}
        />
      )}
      {selectedTransaction && (
        <TransactionSheet
          transaction={selectedTransaction}
          onClose={() => setSelectedTransaction(null)}
          onComplete={() => void loadDashboard()}
          onRepeatTransfer={(details) => {
            setSelectedTransaction(null)
            setTransferQrPrefill(details)
            setShowTransfer(true)
          }}
        />
      )}
      {biometricOfferEmail &&
        session?.role === "merchant" &&
        session.email === biometricOfferEmail &&
        securityStatus?.pinConfigured && (
          <BiometricEnrollmentPrompt
            busy={biometricBusy}
            error={biometricError}
            onEnable={() => void enableBiometricSignIn()}
            onSkip={dismissBiometricOffer}
          />
        )}
      {showNotifications && (
        <div
          className="sheet-backdrop"
          role="presentation"
          onMouseDown={() => setShowNotifications(false)}
          {...pullRefreshHandlers}
        >
          <AccessibleDialog
            className="payment-sheet"
            aria-labelledby="notification-inbox-title"
            onRequestClose={() => setShowNotifications(false)}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <span className="sheet-handle" />
            <header className="sheet-header">
              <div>
                <span className="eyebrow">MERCHANT UPDATES</span>
                <h2 id="notification-inbox-title">Notifications</h2>
              </div>
              <IconButton
                label="Close"
                onClick={() => setShowNotifications(false)}
              >
                <X size={19} />
              </IconButton>
            </header>
            <MerchantNotificationInbox
              refreshVersion={refreshVersion}
              pullDistance={pullDistance}
              pullRefreshing={pullRefreshing}
              onUnreadCountChange={setUnreadNotificationCount}
            />
            <Button
              variant="secondary"
              onClick={() => setShowNotifications(false)}
            >
              Done
            </Button>
          </AccessibleDialog>
        </div>
      )}
      {updateAvailable && (
        <UpdateAvailablePrompt
          {...updateAvailable}
          onDismiss={() => {
            dismissedUpdateVersionRef.current = updateAvailable.version
            setUpdateAvailable(null)
          }}
        />
      )}
    </div>
  )
}
