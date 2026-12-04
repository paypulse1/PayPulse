import { expect, test } from "@playwright/test"
import { signInAsMerchant } from "./support/merchant-session"

test("invoice controls remain hidden in production even when enabled at build time", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("drpay_payment_environment_preference", "production")
  })
  await signInAsMerchant(page)
  await page.getByRole("navigation", { name: "App navigation" })
    .getByRole("button", { name: "Wallet", exact: true }).click()
  await expect(page.getByRole("region", { name: "Collection fee statements" })).toHaveCount(0)
})

test("invoice payment requires approval and retries with the same key", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("drpay_payment_environment_preference", "sandbox")
  })
  await signInAsMerchant(page)
  const id = "e8f64de1-848d-487b-b7b1-b0eb8bdcb5ac"
  let paid = false
  let approvals = 0
  const keys: string[] = []
  await page.route("https://api.drp.test/v1/merchant-invoices**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith("/authorize")) {
      approvals += 1
      expect(route.request().postDataJSON()).toMatchObject({
        method: "pin", pin: "1234", idempotencyKey: id,
      })
      await route.fulfill({ json: { stepUpToken: "test-step-up" } })
    } else if (path.endsWith("/pay")) {
      keys.push(route.request().headers()["idempotency-key"])
      expect(route.request().headers()["x-step-up-token"]).toBe("test-step-up")
      if (keys.length === 1) {
        await route.fulfill({ status: 503, json: { error: "Payment status unknown. Try again." } })
      } else {
        paid = true
        await route.fulfill({ json: { created: false, reference: "INV-2026-01-test", amount: "5.00", paid_at: "2026-02-01T00:00:00Z" } })
      }
    } else {
      await route.fulfill({ json: { items: [{
        id, reference: "INV-2026-01-test", billingMonth: "2026-01",
        collections: "1000.00", refunds: "0.00", adjustments: "0.00",
        openingCarry: "0.00", netCollections: "1000.00", closingCarry: "0.00",
        amountDue: "5.00", issuedAt: "2026-02-01T00:00:00Z",
        dueAt: "2026-02-15T00:00:00Z", paidAt: paid ? "2026-02-01T00:00:00Z" : null,
        status: paid ? "paid" : "overdue",
      }], nextBefore: null } })
    }
  })
  await page.getByRole("navigation", { name: "App navigation" })
    .getByRole("button", { name: "Wallet", exact: true }).click()
  const section = page.getByRole("region", { name: "Collection fee statements" })
  await expect(section.getByText("Amount due: PHP 5.00 · overdue")).toBeVisible()
  await section.getByRole("button", { name: "Review payment" }).click()
  expect(approvals).toBe(0)
  const approve = section.getByRole("button", { name: "Approve with MPIN" })
  await expect(approve).toBeDisabled()
  await section.getByLabel("Four-digit MPIN").fill("1234")
  await approve.click()
  await expect(section.getByRole("alert")).toContainText("Payment status unknown")
  await approve.click()
  await expect(section.getByRole("status")).toContainText("Payment recorded")
  await expect(section.getByText("Amount due: PHP 5.00 · paid")).toBeVisible()
  expect(approvals).toBe(2)
  expect(keys).toEqual([id, id])
})
