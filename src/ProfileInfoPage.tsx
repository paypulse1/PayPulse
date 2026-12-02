import { useEffect, useState } from "react"
import { Capacitor } from "@capacitor/core"
import {
  AlertCircle,
  ArrowDownLeft,
  Bell,
  ChevronLeft,
  ChevronRight,
  Download,
  Fingerprint,
  LoaderCircle,
  Mail,
  ReceiptText,
  Send,
  ShieldCheck,
  Store,
} from "lucide-react"
import {
  getInstitutions,
  getApiBaseUrl,
  getMerchantNotificationPreferences,
  getMerchantCheckoutPreferences,
  saveMerchantNotificationPreferences,
  saveMerchantCheckoutPreferences,
  type DashboardData,
  type MerchantNotificationPreferences,
  type MerchantSecurityStatus,
  type Institution,
  type Session,
} from "./lib/swiftpay"
import MerchantAuthMethods from "./MerchantAuthMethods"
import { supportsBiometricLogin } from "./lib/biometric"
import { supportEmail } from "./LegalPages"
import { InstitutionLogo } from "./QrPaymentDisplay"
import { DeveloperCenter, KybSetupPanel } from "./MerchantSetup"
import { Button } from "./AppPrimitives"
import useBalanceVisibility from "./useBalanceVisibility"
import { CheckoutBrandingFields, DEFAULT_CHECKOUT_BRANDING } from "./CheckoutBranding"

function MerchantProfileDetails({
  session,
  data,
  balanceVisible,
}: {
  session: Session
  data: DashboardData
  balanceVisible: boolean
}) {
  return (
    <>
      <div className="profile-detail-hero">
        <span className="profile-avatar">
          <Store size={20} aria-hidden="true" />
        </span>
        <div>
          <strong>{session.email}</strong>
          <span className="profile-account-badge">
            <Store size={12} aria-hidden="true" /> Merchant account
          </span>
        </div>
      </div>
      <dl className="detail-list">
        <div>
          <dt>Account role</dt>
          <dd>{session.role.replace("_", " ")}</dd>
        </div>
        <div>
          <dt>Wallet type</dt>
          <dd>
            {data.walletAccounting === "merchant_ledger"
              ? "Merchant-specific PayPulse ledger"
              : data.walletAccounting === "provider_wallet"
                ? "Pooled provider wallet"
                : "Internal ledger"}
          </dd>
        </div>
        <div>
          <dt>Bank name</dt>
          <dd>Netbank (Rural Bank of Romblon)</dd>
        </div>
        <div>
          <dt>Available Balance</dt>
          <dd>{balanceVisible ? data.availableBalance : "₱ ••••••"}</dd>
        </div>
        <div>
          <dt>Environment</dt>
          <dd>
            {data.paymentEnvironment === "production" ? "Live" : "Sandbox"}
          </dd>
        </div>
      </dl>
    </>
  )
}

function CheckoutEmailBrandingSettings({
  refreshVersion,
}: {
  refreshVersion: number
}) {
  const [branding, setBranding] = useState(DEFAULT_CHECKOUT_BRANDING)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [loadError, setLoadError] = useState("")
  const [notice, setNotice] = useState("")

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError("")
    getMerchantCheckoutPreferences()
      .then((preferences) => {
        if (active) setBranding(preferences)
      })
      .catch((requestError) => {
        if (active)
          setLoadError(
            requestError instanceof Error
              ? requestError.message
              : "Could not load checkout branding.",
          )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshVersion])

  async function saveBranding() {
    setSaving(true)
    setError("")
    setNotice("")
    try {
      setBranding(await saveMerchantCheckoutPreferences(branding))
      setNotice("Checkout and email branding defaults saved.")
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not save checkout branding.",
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="checkout-branding-settings">
      <div className="profile-info-intro">
        <strong>Reusable payment defaults</strong>
        <p>
          These values prefill each new request. You can override them for an
          individual payment without changing the saved defaults.
        </p>
      </div>
      {loading ? (
        <div className="profile-sheet-state" role="status">
          <LoaderCircle className="spin" size={17} />
          Loading branding…
        </div>
      ) : loadError ? (
        <div className="inline-error" role="alert">
          <AlertCircle size={15} />
          <span>{loadError} Pull down to try again.</span>
        </div>
      ) : (
        <>
          <CheckoutBrandingFields value={branding} onChange={setBranding} />
          {error && (
            <div className="inline-error" role="alert">
              <AlertCircle size={15} />
              {error}
            </div>
          )}
          {notice && (
            <p className="profile-info-note" role="status">
              {notice}
            </p>
          )}
          <Button disabled={saving} onClick={() => void saveBranding()}>
            {saving ? "Saving…" : "Save branding defaults"}
          </Button>
        </>
      )}
    </div>
  )
}

export function ProfileInfoPage({
  title,
  backLabel,
  session,
  data,
  refreshVersion,
  securityStatus,
  notificationPermission,
  pushRegistrationState,
  pushError,
  biometricAvailable,
  biometricEnabled,
  biometricBusy,
  biometricError,
  onClose,
  onExport,
  onEnablePush,
  onEnableBiometric,
  onDisableBiometric,
}: {
  title: string
  backLabel: string
  session: Session
  data: DashboardData
  refreshVersion: number
  securityStatus: MerchantSecurityStatus | null
  notificationPermission: string
  pushRegistrationState: "idle" | "registering" | "registered" | "error"
  pushError: string
  biometricAvailable: boolean
  biometricEnabled: boolean
  biometricBusy: boolean
  biometricError: string
  onClose: () => void
  onExport: () => void
  onEnablePush: () => void
  onEnableBiometric: () => void
  onDisableBiometric: () => void
}) {
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [institutionsLoading, setInstitutionsLoading] = useState(false)
  const [institutionsError, setInstitutionsError] = useState("")
  const [notificationPreferences, setNotificationPreferences] =
    useState<MerchantNotificationPreferences | null>(null)
  const [notificationPreferencesError, setNotificationPreferencesError] =
    useState("")
  const [savingNotificationPreference, setSavingNotificationPreference] =
    useState(false)
  const { balanceVisible } = useBalanceVisibility()

  useEffect(() => {
    if (title !== "Notifications") return
    let active = true
    setNotificationPreferencesError("")
    getMerchantNotificationPreferences()
      .then((preferences) => {
        if (active) setNotificationPreferences(preferences)
      })
      .catch((requestError) => {
        if (active)
          setNotificationPreferencesError(
            requestError instanceof Error
              ? requestError.message
              : "Could not load notification preferences.",
          )
      })
    return () => {
      active = false
    }
  }, [refreshVersion, title])

  async function toggleNotificationPreference(
    key: keyof MerchantNotificationPreferences,
  ) {
    if (!notificationPreferences || savingNotificationPreference) return
    setSavingNotificationPreference(true)
    setNotificationPreferencesError("")
    try {
      const updated = await saveMerchantNotificationPreferences({
        ...notificationPreferences,
        [key]: !notificationPreferences[key],
      })
      setNotificationPreferences(updated)
    } catch (requestError) {
      setNotificationPreferencesError(
        requestError instanceof Error
          ? requestError.message
          : "Could not update notification preferences.",
      )
    } finally {
      setSavingNotificationPreference(false)
    }
  }

  useEffect(() => {
    if (title !== "Transfer banks") return
    let active = true
    setInstitutionsLoading(true)
    setInstitutionsError("")
    getInstitutions()
      .then((result) => {
        if (active) setInstitutions(result)
      })
      .catch((requestError) => {
        if (active)
          setInstitutionsError(
            requestError instanceof Error
              ? requestError.message
              : "Could not load transfer banks.",
          )
      })
      .finally(() => {
        if (active) setInstitutionsLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshVersion, title])

  const successfulTransactions = data.transactions.filter(
    (transaction) => transaction.status === "Completed",
  )
  const pendingTransactions = data.transactions.filter(
    (transaction) => transaction.status === "Pending",
  )
  const failedTransactions = data.transactions.filter(
    (transaction) => transaction.status === "Failed",
  )
  const supportSubject = encodeURIComponent("PayPulse merchant support request")
  const supportBody = encodeURIComponent(
    `Merchant account: ${session.email}\nIssue:\nTransaction reference (if applicable):\nCurrent status (if applicable):\n\nNever include your MPIN, one-time code, or full bank account details.`,
  )
  const supportHref = `mailto:${supportEmail}?subject=${supportSubject}&body=${supportBody}`

  return (
    <section className="profile-info-page" aria-label={title}>
      <header className="profile-info-page-header">
        <button type="button" className="profile-back-button" onClick={onClose}>
          <ChevronLeft size={16} /> {backLabel}
        </button>
      </header>

      {title === "Checkout & email branding" && (
        <CheckoutEmailBrandingSettings refreshVersion={refreshVersion} />
      )}

      {title === "Merchant profile" && (
        <MerchantProfileDetails
          session={session}
          data={data}
          balanceVisible={balanceVisible}
        />
      )}

      {title === "Social accounts" && <MerchantAuthMethods />}

      {title === "Transfer banks" && (
        <>
          <div className="profile-info-intro">
            <strong>Supported transfer destinations</strong>
            <p>
              Availability is provided by SwiftPay. Each bank may support
              {Capacitor.isNativePlatform()
                ? " InstaPay. PESONet transfers are available only when signed in through a web browser."
                : " InstaPay, PESONet, or both."}
            </p>
          </div>
          {institutionsLoading ? (
            <div className="profile-sheet-state" role="status">
              <LoaderCircle className="spin" size={17} />
              Loading supported banks…
            </div>
          ) : institutionsError ? (
            <div className="inline-error" role="alert">
              <AlertCircle size={15} />
              {institutionsError} Pull down to try again.
            </div>
          ) : institutions.length === 0 ? (
            <p className="profile-sheet-state">
              No transfer banks are currently available.
            </p>
          ) : (
            <div className="profile-bank-list">
              {institutions.map((institution) => (
                <div className="profile-bank-row" key={institution.code}>
                  <InstitutionLogo
                    institution={institution}
                    className="profile-bank-logo"
                  />
                  <strong>{institution.name}</strong>
                  <span className="profile-rails">
                    {institution.instapayEnabled && <small>InstaPay</small>}
                    {!Capacitor.isNativePlatform() &&
                      institution.pesonetEnabled && <small>PESONet</small>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {title === "Statements" && (
        <>
          <div className="profile-statement-summary">
            <div>
              <strong>{data.transactions.length}</strong>
              <span>Transactions</span>
            </div>
            <div>
              <strong>{successfulTransactions.length}</strong>
              <span>Completed</span>
            </div>
            <div>
              <strong>{pendingTransactions.length}</strong>
              <span>Pending</span>
            </div>
            <div>
              <strong>{failedTransactions.length}</strong>
              <span>Failed</span>
            </div>
          </div>
          <div className="profile-info-intro">
            <strong>Recent wallet activity</strong>
            <p>
              Download the available activity as a CSV statement for your
              records.
            </p>
          </div>
          {data.transactions.length > 0 ? (
            <div className="profile-recent-list">
              {data.transactions.slice(0, 5).map((transaction) => (
                <div key={transaction.id}>
                  <span>
                    <strong>{transaction.description}</strong>
                    <small>
                      {transaction.date} · {transaction.status}
                    </small>
                  </span>
                  <strong>{transaction.amount}</strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="profile-sheet-state">
              No wallet activity is available yet.
            </p>
          )}
          <Button icon={<Download size={16} />} onClick={onExport}>
            Download CSV statement
          </Button>
        </>
      )}

      {title === "Security" && (
        <>
          <div className="profile-security-status">
            <span>
              <ShieldCheck size={20} />
            </span>
            <div>
              <strong>Account protection</strong>
              <small>Security controls for this merchant session</small>
            </div>
          </div>
          <dl className="detail-list">
            <div>
              <dt>Device verification</dt>
              <dd>Email code required</dd>
            </div>
            <div>
              <dt>Transfer approval</dt>
              <dd>
                {securityStatus?.pinConfigured
                  ? "MPIN enabled"
                  : "MPIN setup required"}
              </dd>
            </div>
            <div>
              <dt>Biometric sign-in</dt>
              <dd>
                {biometricEnabled
                  ? "Enabled on this device"
                  : biometricAvailable
                    ? "Available on this device"
                    : "Not available on this device"}
              </dd>
            </div>
            <div>
              <dt>Session expires</dt>
              <dd>{new Date(session.expiresAt).toLocaleString()}</dd>
            </div>
          </dl>
          <MerchantAuthMethods />
          {biometricError && (
            <div className="inline-error" role="alert">
              <AlertCircle size={15} />
              {biometricError}
            </div>
          )}
          {(biometricAvailable || biometricEnabled) && (
            <>
              <Button
                disabled={biometricBusy}
                variant={biometricEnabled ? "secondary" : "primary"}
                onClick={
                  biometricEnabled ? onDisableBiometric : onEnableBiometric
                }
                icon={
                  biometricBusy ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <Fingerprint size={16} />
                  )
                }
              >
                {biometricBusy
                  ? "Updating…"
                  : biometricEnabled
                    ? "Disable biometric sign-in"
                    : "Enable biometric sign-in"}
              </Button>
            </>
          )}
          {!biometricAvailable && supportsBiometricLogin() && (
            <p className="profile-info-note">
              Enroll a strong biometric in Android settings to use biometric
              sign-in. Your MPIN and email verification remain available.
            </p>
          )}
          <p className="profile-info-note">
            Never share your one-time code or MPIN. Outgoing transfers require
            MPIN approval or, when enabled, biometric verification.
          </p>
        </>
      )}

      {title === "Notifications" && (
        <>
          {notificationPreferencesError && (
            <div className="inline-error" role="alert">
              <AlertCircle size={15} />
              {notificationPreferencesError}
            </div>
          )}
          <div className="profile-info-intro">
            <strong>Transaction events</strong>
            <p>Choose which successful transaction types can send alerts.</p>
          </div>
          {([
            [
              "paymentsEnabled",
              "Successful incoming payments",
              "Confirmed collections",
            ],
            [
              "transfersEnabled",
              "Successful outgoing transfers",
              "Provider-confirmed transfers",
            ],
          ] as const).map(([key, label, description]) => (
            <div className="profile-notification-option" key={key}>
              <span className="profile-notification-icon">
                {key === "paymentsEnabled" ? (
                  <ArrowDownLeft size={18} />
                ) : (
                  <Send size={18} />
                )}
              </span>
              <div>
                <strong>{label}</strong>
                <small>{description}</small>
              </div>
              <button
                type="button"
                className={`profile-notification-state ${
                  notificationPreferences?.[key] ? "enabled" : ""
                }`}
                disabled={
                  savingNotificationPreference || !notificationPreferences
                }
                aria-pressed={notificationPreferences?.[key] || false}
                onClick={() => void toggleNotificationPreference(key)}
              >
                {notificationPreferences?.[key] ? "ON" : "OFF"}
              </button>
            </div>
          ))}
          <div className="profile-notification-option">
            <span className="profile-notification-icon">
              <ReceiptText size={18} />
            </span>
            <div>
              <strong>Email notifications</strong>
              <small>Successful incoming payments and outgoing transfers</small>
              <small>{session.email}</small>
            </div>
            <button
              type="button"
              className={`profile-notification-state ${
                notificationPreferences?.emailEnabled ? "enabled" : ""
              }`}
              disabled={
                savingNotificationPreference || !notificationPreferences
              }
              aria-pressed={notificationPreferences?.emailEnabled || false}
              onClick={() => void toggleNotificationPreference("emailEnabled")}
            >
              {notificationPreferences?.emailEnabled ? "ON" : "OFF"}
            </button>
          </div>
          <div className="profile-notification-option">
            <span className="profile-notification-icon">
              <Bell size={18} />
            </span>
            <div>
              <strong>Push notifications</strong>
              <small>
                {notificationPermission === "unavailable"
                  ? "Push notifications are available in the Android app"
                  : notificationPermission === "denied"
                    ? "Permission is blocked in device settings"
                    : pushRegistrationState === "registered"
                      ? "This device is registered for transaction alerts"
                      : pushRegistrationState === "registering"
                        ? "Registering this device for transaction alerts…"
                        : pushRegistrationState === "error"
                          ? "Device registration needs attention"
                          : notificationPermission === "granted"
                            ? "Permission is enabled; finish device registration"
                            : "Enable alerts on this device for successful transactions"}
              </small>
            </div>
            <button
              type="button"
              className={`profile-notification-state ${
                notificationPreferences?.pushEnabled &&
                pushRegistrationState === "registered"
                  ? "enabled"
                  : ""
              }`}
              disabled={
                savingNotificationPreference || !notificationPreferences
              }
              aria-pressed={notificationPreferences?.pushEnabled || false}
              onClick={() => void toggleNotificationPreference("pushEnabled")}
            >
              {!notificationPreferences?.pushEnabled
                ? "OFF"
                : notificationPermission === "unavailable"
                  ? "APP ONLY"
                  : notificationPermission === "denied"
                    ? "BLOCKED"
                    : pushRegistrationState === "registered"
                      ? "ON"
                      : pushRegistrationState === "registering"
                        ? "SETUP"
                        : notificationPermission === "granted"
                          ? "RETRY"
                          : "OFF"}
            </button>
          </div>
          {pushError && (
            <div className="inline-error" role="alert">
              <AlertCircle size={15} />
              {pushError}
            </div>
          )}
          {notificationPermission !== "unavailable" && (
            <Button
              onClick={onEnablePush}
              disabled={pushRegistrationState === "registering"}
              icon={<Bell size={16} />}
            >
              {notificationPermission === "granted"
                ? "Retry push setup"
                : notificationPermission === "denied"
                  ? "Check notification permission"
                  : "Enable push notifications"}
            </Button>
          )}
          {notificationPermission === "denied" && (
            <p className="profile-info-note">
              If access is still blocked, enable notifications in Android
              Settings → Apps → PayPulse → Notifications.
            </p>
          )}
          <p className="profile-info-note">
            Email alerts are sent after the payment provider confirms the
            transaction.
          </p>
        </>
      )}

      {title === "KYB verification" && (
        <KybSetupPanel refreshVersion={refreshVersion} />
      )}

      {title === "Developer hub" && (
        <DeveloperCenter
          refreshVersion={refreshVersion}
          apiBaseUrl={getApiBaseUrl()}
          paymentEnvironment={data.paymentEnvironment}
        />
      )}

      {title === "Help center" && (
        <>
          <div className="profile-info-intro">
            <strong>Guides and common questions</strong>
            <p>
              Quick checks for payments, transfers, balances, and account
              access.
            </p>
          </div>
          <div className="profile-help-faq-list">
            <details>
              <summary>Payment is pending or not showing</summary>
              <p>
                Refresh Wallet activity and check the latest provider status. A
                payer screenshot or return to checkout is not confirmation. Wait
                for the status to resolve before creating another payment
                request to avoid duplicates.
              </p>
            </details>
            <details>
              <summary>
                Transfer is pending or the recipient has not received it
              </summary>
              <p>
                Pending means the provider has not confirmed settlement yet.
                Don’t submit the transfer again while it is pending. Check the
                final status in Wallet activity; if it is completed but the
                recipient is not credited, contact the recipient’s bank and
                PayPulse with the transfer reference.
              </p>
            </details>
            <details>
              <summary>Available Balance Looks Different</summary>
              <p>
                Pending or outcome-unknown transfers can reserve funds. Floating
                balance is separate from the merchant operational ledger.
                Compare Wallet activity with your statement for the
                transaction-level amounts.
              </p>
            </details>
            <details>
              <summary>I can’t sign in or forgot my MPIN</summary>
              <p>
                Verify a new device with the code sent to your merchant email.
                On a trusted device, use your MPIN; choose the email-code
                verification option if you need to recover access. If you can no
                longer access that email, contact PayPulse support.
              </p>
            </details>
          </div>
          <a className="profile-support-link" href={supportHref}>
            <Mail size={17} />
            <span>
              <strong>Email PayPulse support</strong>
              <small>{supportEmail}</small>
            </span>
            <ChevronRight size={17} />
          </a>
          <p className="profile-info-note">
            The email draft includes your merchant email and prompts for the
            issue, transaction reference, and status. Never send your MPIN,
            one-time verification code, or full bank account details.
          </p>
        </>
      )}

      <Button variant="secondary" onClick={onClose}>
        Back to profile
      </Button>
    </section>
  )
}
