import { expect, test } from "@playwright/test"

for (const width of [320, 768, 1440]) {
  test(`operations console remains navigable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript(() => {
      sessionStorage.setItem("drpay_session", JSON.stringify({
        accessToken: "test-admin-session",
        email: "admin@example.test",
        role: "super_admin",
        expiresAt: Date.now() + 3600000,
      }))
    })
    await page.route("https://api.drp.test/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname
      const body = path === "/v1/admin/settings"
        ? { krwToPhpRate: null, usdtAddress: "", usdtNetwork: "", collectionFeePercent: 0, transferFeeFixed: 0, instapayEnabled: true, pesonetEnabled: true, superAdminFeeWallet: 50 }
        : path === "/v1/admin/maintenance-mode" || path === "/v1/maintenance-status"
          ? { enabled: false }
          : []
      await route.fulfill({ json: body })
    })
    await page.goto("/bossd")
    await expect(page.getByRole("heading", { name: "Your operations, at a glance." })).toBeVisible()
    await expect(page.getByText("₱50.00", { exact: true })).toBeVisible()
    expect(await page.locator("body").evaluate((body) => body.scrollWidth <= window.innerWidth + 1)).toBe(true)
    await page.getByRole("button", { name: "Payments to review" }).click()
    await expect(page.getByRole("heading", { name: "QRPH payments" })).toBeVisible()
    await page.getByRole("navigation", { name: "Operations console navigation" }).getByRole("button", { name: "Overview" }).click()
    await expect(page.getByRole("heading", { name: "Review queue" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Turn maintenance on" })).toBeVisible()
  })
}
