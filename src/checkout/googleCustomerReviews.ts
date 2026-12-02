import { useEffect, useRef } from "react"
import type { PublicCheckout } from "../lib/swiftpay"
import { isPaidCheckoutStatus } from "./checkoutPresentation"

const GOOGLE_MERCHANT_ID = 5899979224
const DELIVERY_COUNTRY = "PH"

export type SurveyOptInOptions = {
  merchant_id: number
  order_id: string
  email: string
  delivery_country: string
  estimated_delivery_date: string
}

type GoogleSurveyOptInApi = {
  load: (api: string, callback: () => void) => void
  surveyoptin?: {
    render: (options: SurveyOptInOptions) => void
  }
}

declare global {
  interface Window {
    gapi?: GoogleSurveyOptInApi
  }
}

let googleSurveyScript: Promise<GoogleSurveyOptInApi> | null = null

function loadGoogleSurveyScript() {
  if (window.gapi) return Promise.resolve(window.gapi)
  if (googleSurveyScript) return googleSurveyScript

  googleSurveyScript = new Promise<GoogleSurveyOptInApi>((resolve, reject) => {
    const script = document.createElement("script")
    script.id = "google-customer-reviews-script"
    script.src = "https://apis.google.com/js/platform.js"
    script.async = true
    script.defer = true
    script.onload = () => {
      if (window.gapi) resolve(window.gapi)
      else reject(new Error("Google Customer Reviews did not initialize."))
    }
    script.onerror = () =>
      reject(new Error("Google Customer Reviews could not be loaded."))
    document.head.append(script)
  }).catch((error: unknown) => {
    googleSurveyScript = null
    throw error
  })

  return googleSurveyScript
}

type SurveyCheckoutFields = Partial<
  Pick<
    PublicCheckout,
    "status" | "customerEmail" | "estimatedDeliveryDate" | "referenceNo"
  >
>

/** Returns opt-in options only for paid checkouts with complete order details. */
export function getSurveyOptInOptions(
  checkout: SurveyCheckoutFields | null | undefined,
): SurveyOptInOptions | null {
  const status = checkout?.status
  const email = checkout?.customerEmail
  const estimatedDeliveryDate = checkout?.estimatedDeliveryDate
  const referenceNo = checkout?.referenceNo
  if (
    !status ||
    !isPaidCheckoutStatus(status) ||
    !email ||
    !estimatedDeliveryDate ||
    !referenceNo
  ) {
    return null
  }
  return {
    merchant_id: GOOGLE_MERCHANT_ID,
    order_id: referenceNo,
    email,
    delivery_country: DELIVERY_COUNTRY,
    estimated_delivery_date: estimatedDeliveryDate,
  }
}

/** Shows the Google Customer Reviews opt-in once per checkout after payment. */
export function useGoogleSurveyOptIn(
  checkout: PublicCheckout | null,
  code: string,
) {
  const renderedFor = useRef("")
  const status = checkout?.status
  const customerEmail = checkout?.customerEmail
  const estimatedDeliveryDate = checkout?.estimatedDeliveryDate
  const referenceNo = checkout?.referenceNo

  useEffect(() => {
    const options = getSurveyOptInOptions({
      status,
      customerEmail,
      estimatedDeliveryDate,
      referenceNo,
    })
    if (!options || renderedFor.current === code) return

    renderedFor.current = code
    let active = true
    void loadGoogleSurveyScript()
      .then((gapi) => {
        gapi.load("surveyoptin", () => {
          if (!active) return
          try {
            const render = gapi.surveyoptin?.render
            if (!render) {
              console.error(
                "Google Customer Reviews survey opt-in API is unavailable.",
              )
              return
            }
            render(options)
          } catch (requestError) {
            console.error(
              "Google Customer Reviews opt-in could not be rendered.",
              requestError,
            )
          }
        })
      })
      .catch((requestError: unknown) => {
        if (active) {
          console.error(
            "Google Customer Reviews opt-in could not be loaded.",
            requestError,
          )
        }
      })

    return () => {
      active = false
    }
  }, [status, customerEmail, estimatedDeliveryDate, referenceNo, code])
}
