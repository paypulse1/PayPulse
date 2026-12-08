import { expect, test } from "@playwright/test"
import { signInAsMerchant } from "./support/merchant-session"

test("marketing wordmark uses the shared PayPulse brand mark styling", async ({
  page,
}) => {
  await page.goto("/marketing")
  const logo = page.locator(".drpay-brand .paypulse-logo").first()
  const mark = logo.locator(".paypulse-logo-mark")
  await expect(mark).toBeVisible()
  await expect(mark).toHaveJSProperty("naturalWidth", 512)
  await expect(logo).toContainText("PayPulse")
  await expect(mark).toHaveCSS("border-radius", "12px")
  await expect(mark).toHaveCSS("border-top-width", "1px")
  await expect(logo.locator(".paypulse-wordmark-accent")).toHaveCSS(
    "background-image",
    /linear-gradient/,
  )
})

test("merchant header keeps the branded wordmark legible", async ({ page }) => {
  await signInAsMerchant(page)
  const logo = page.locator(".brand .paypulse-logo")
  await expect(logo.locator(".paypulse-logo-mark")).toBeVisible()
  await expect(logo.locator(".paypulse-logo-name")).toContainText("PayPulse")
})
