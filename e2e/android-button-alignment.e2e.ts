import { expect, test } from "@playwright/test"
import { signInAsMerchant } from "./support/merchant-session"

for (const width of [320, 440]) {
  test(`Android button groups are centered at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await signInAsMerchant(page)
    await page.evaluate(() => document.documentElement.classList.add("native-app"))
    await page.getByRole("navigation", { name: "App navigation" })
      .getByRole("button", { name: "Profile", exact: true }).click()

    const shortcuts = page.locator(".profile-shortcuts")
    await expect(shortcuts).toBeVisible()
    const positions = await shortcuts.evaluate((grid) => {
      const buttons = Array.from(grid.children) as HTMLElement[]
      const bounds = grid.getBoundingClientRect()
      return {
        center: bounds.left + bounds.width / 2,
        buttons: buttons.map((button) => {
          const rect = button.getBoundingClientRect()
          return { left: rect.left, right: rect.right, center: rect.left + rect.width / 2 }
        }),
      }
    })
    expect(positions.buttons.length).toBeGreaterThan(0)
    for (const button of positions.buttons) {
      expect(button.left).toBeGreaterThanOrEqual(0)
      expect(button.right).toBeLessThanOrEqual(width)
    }
    if (positions.buttons.length % 2 === 1) {
      expect(Math.abs(positions.buttons.at(-1)!.center - positions.center)).toBeLessThan(1)
    }

    const offsets = await page.evaluate(() => {
      const fixture = document.createElement("div")
      fixture.className = "app-stage admin-screen"
      document.body.append(fixture)
      const classes = [
        "result-actions",
        "payment-link-share-actions",
        "admin-transfer-request-actions",
        "admin-kyb-actions",
        "profile-shortcuts",
      ]
      const result = classes.map((className) => {
        const group = document.createElement("div")
        group.className = className
        const button = document.createElement("button")
        button.textContent = "Action"
        if (className === "profile-shortcuts") button.className = "all-access-item"
        group.append(button)
        fixture.append(group)
        const groupRect = group.getBoundingClientRect()
        const buttonRect = button.getBoundingClientRect()
        return Math.abs(
          groupRect.left + groupRect.width / 2 - buttonRect.left - buttonRect.width / 2,
        )
      })
      fixture.remove()
      return result
    })
    for (const offset of offsets) expect(offset).toBeLessThan(1)
  })
}
