import {
  CheckoutBrandHeader,
  CheckoutFooter,
  CheckoutLoading,
  CheckoutUnavailable,
} from "./checkout/CheckoutChrome"
import CheckoutDetails from "./checkout/CheckoutDetails"
import { useCopyFeedback, usePublicCheckout } from "./checkout/checkoutHooks"
import { useGoogleSurveyOptIn } from "./checkout/googleCustomerReviews"

export default function Checkout({ code }: { code: string }) {
  const { checkout, error, setError } = usePublicCheckout(code)
  const referenceCopy = useCopyFeedback(setError)
  useGoogleSurveyOptIn(checkout, code)

  return (
    <main className="checkout-screen">
      <section className="checkout-card" aria-labelledby="checkout-title">
        <CheckoutBrandHeader checkout={checkout} />
        {!checkout && !error && <CheckoutLoading />}
        {error && !checkout && <CheckoutUnavailable message={error} />}
        {checkout && (
          <CheckoutDetails
            checkout={checkout}
            error={error}
            referenceCopied={referenceCopy.copied}
            onCopyReference={() => void referenceCopy.copy(checkout.referenceNo)}
          />
        )}
      </section>
      <CheckoutFooter />
    </main>
  )
}
