import { expect, test, type Locator } from "@playwright/test"
import { signInAsMerchant } from "./support/merchant-session"

async function expectSingleWrapperFocus(input: Locator) {
  await input.focus()
  await expect(input).toHaveCSS("outline-style", "none")
  await expect(input).toHaveCSS("box-shadow", "none")
  await expect(input).toHaveCSS("border-top-width", "0px")
  await expect(input.locator("..")).toHaveCSS("outline-style", "solid")
}

for (const nativeTheme of [false, true]) {
  test(`input focus uses one indicator in ${nativeTheme ? "native" : "web"} theme`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 440, height: 900 })
    await signInAsMerchant(page)
    if (nativeTheme) {
      await page.evaluate(() => document.documentElement.classList.add("native-app"))
    }
    await page.route("https://api.drp.test/v1/disbursement-institutions", (route) =>
      route.fulfill({
        json: [{ code: "TEST_BANK", name: "Test bank", instapayEnabled: true }],
      }),
    )
    await page.getByRole("navigation", { name: "App navigation" })
      .getByRole("button", { name: "Transfer", exact: true }).click()
    await page.getByRole("button", { name: "New transfer", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Bank transfer" })
    await expectSingleWrapperFocus(dialog.locator(".amount-field input"))
    const recipient = dialog.getByLabel("Recipient full name")
    await recipient.focus()
    await expect(recipient).toHaveCSS("outline-style", "solid")
    await expect(recipient).toHaveCSS("box-shadow", "none")
    await dialog.getByRole("button", { name: "Bank or wallet" }).click()
    const search = dialog.getByLabel("Search banks or wallets")
    await expectSingleWrapperFocus(search)
    await expect(search).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
    await search.fill("Test")
    await expect(dialog.getByRole("option", { name: /Test bank/ })).toBeVisible()
  })
}
