import { expect, test } from "@playwright/test"

const MARKETING_PATH = "/marketing"
const BACKEND_UNAVAILABLE_MESSAGE =
  /not connected to a (merchant|customer) backend/i

test("UI verification opens /marketing and renders the homepage, not the backend-unavailable screen", async ({
  page,
}) => {
  const response = await page.goto(MARKETING_PATH)
  expect(response?.ok()).toBe(true)
  await expect(page).toHaveURL(new RegExp(`${MARKETING_PATH}/?$`))

  await expect(page.locator(".drpay-home")).toBeVisible()
  await expect(page.getByRole("banner")).toBeVisible()
  await expect(page.getByRole("main")).toBeVisible()
  await expect(page.getByRole("contentinfo")).toBeVisible()
  await expect(
    page.getByRole("heading", { level: 1, name: "Payments, made clearer." }),
  ).toBeVisible()
  await expect(page.getByText(BACKEND_UNAVAILABLE_MESSAGE)).toHaveCount(0)

  const heroPhoto = page.locator(".drpay-home main img").first()
  await expect
    .poll(() =>
      heroPhoto.evaluate(
        (image) =>
          image instanceof HTMLImageElement &&
          image.complete &&
          image.naturalWidth > 0,
      ),
    )
    .toBe(true)
})

test.describe("marketing homepage at a mobile viewport", () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" })

  test("supports keyboard disclosure, skip navigation, and short-screen access", async ({ page }) => {
    await page.goto(MARKETING_PATH)
    const skipLink = page.getByRole("link", { name: "Skip to main content" })
    await expect(skipLink).toBeAttached()
    await page.keyboard.press("Tab")
    await expect(skipLink).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("main")).toBeFocused()

    await page.goto(MARKETING_PATH)
    const navigation = page.getByRole("navigation", { name: "Main navigation" })
    const toggle = navigation.locator('button[aria-controls="drpay-nav-panel"]')
    const panel = page.locator("#drpay-nav-panel")
    await toggle.focus()
    await page.keyboard.press("Enter")
    await page.keyboard.press("Tab")
    await expect(panel.getByRole("link").first()).toBeFocused()
    for (const target of [toggle, ...await panel.getByRole("link").all()]) {
      const bounds = await target.boundingBox()
      expect(bounds?.height).toBeGreaterThanOrEqual(44)
      expect(bounds?.width).toBeGreaterThanOrEqual(44)
    }
    await panel.getByRole("link", { name: "Getting started" }).click()
    await expect(page.getByRole("heading", { name: "A considered start. A clearer day." })).toBeFocused()
    await expect(panel).toBeHidden()

    await toggle.focus()
    await toggle.click()
    await panel.getByRole("link").last().focus()
    await page.keyboard.press("Tab")
    await expect(panel).toBeHidden()

    await page.setViewportSize({ width: 667, height: 320 })
    await toggle.click()
    await expect(panel).toBeVisible()
    const bounds = await panel.boundingBox()
    expect((bounds?.y ?? 0) + (bounds?.height ?? 0)).toBeLessThanOrEqual(320)
    await expect.poll(() => panel.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
    const download = panel.getByRole("link", { name: "Join Google Play testing" })
    await download.focus()
    await expect(download).toBeInViewport()
    await page.keyboard.press("Escape")
    await expect(toggle).toBeFocused()
    await expect(panel).toBeHidden()

    await toggle.click()
    await page.setViewportSize({ width: 1200, height: 800 })
    await expect(panel).toHaveAttribute("data-open", "false")
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(panel).toBeHidden()
  })

  test("renders the homepage and supports the mobile navigation menu", async ({ page }) => {
    await page.goto(MARKETING_PATH)
    await expect(page).toHaveURL(new RegExp(`${MARKETING_PATH}/?$`))
    await expect(page.locator(".drpay-home")).toBeVisible()
    await expect(
      page.getByRole("heading", { level: 1, name: "Payments, made clearer." }),
    ).toBeInViewport()
    await expect(page.getByRole("main")).toBeVisible()
    await expect(page.getByRole("contentinfo")).toBeVisible()
    await expect(page.getByText(BACKEND_UNAVAILABLE_MESSAGE)).toHaveCount(0)
    await expect
      .poll(() =>
        page.locator(".drpay-home main img").first().evaluate(
          (image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
        ),
      )
      .toBe(true)
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true)

    const navigation = page.getByRole("navigation", { name: "Main navigation" })
    const toggle = navigation.getByRole("button", { name: "Open menu" })
    const panel = page.locator("#drpay-nav-panel")
    await expect(toggle).toBeInViewport()
    await expect(toggle).toHaveAttribute("aria-controls", "drpay-nav-panel")
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await expect(panel).toBeHidden()

    await toggle.click()
    const closeToggle = navigation.getByRole("button", { name: "Close menu" })
    await expect(closeToggle).toHaveAttribute("aria-expanded", "true")
    await expect(panel).toBeVisible()
    for (const link of await panel.getByRole("link").all()) {
      await expect(link).toBeInViewport()
    }
    await expect(panel.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", /\/login/)
    const playStoreLink = panel.getByRole("link", { name: "Join Google Play testing" })
    await expect(playStoreLink).toBeVisible()
    await expect(playStoreLink).toHaveAttribute("href", "https://play.google.com/apps/testing/com.paypulse.live")
    await expect(playStoreLink).toHaveAttribute("target", "_blank")
    await expect(playStoreLink).toHaveAttribute("rel", "noopener noreferrer")

    await panel.getByRole("link", { name: "Getting started" }).focus()
    await page.keyboard.press("Escape")
    await expect(panel).toBeHidden()
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await expect(toggle).toBeFocused()

    await toggle.click()
    await closeToggle.click()
    await expect(panel).toBeHidden()
    await expect(toggle).toHaveAttribute("aria-expanded", "false")

    await toggle.click()
    await panel.getByRole("link", { name: "Getting started" }).click()
    await expect(panel).toBeHidden()
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await expect(page).toHaveURL(/\/marketing#how$/)
    await expect(
      page.getByRole("heading", { name: "A considered start. A clearer day." }),
    ).toBeInViewport()
    const headerBounds = await page.getByRole("banner").boundingBox()
    const headingBounds = await page
      .getByRole("heading", { name: "A considered start. A clearer day." })
      .boundingBox()
    expect(headingBounds?.y).toBeGreaterThanOrEqual(
      (headerBounds?.y ?? 0) + (headerBounds?.height ?? 0),
    )
  })
})

test("marketing homepage presents the PayPulse transfer flow", async ({
  page,
}) => {
  await page.goto("/marketing")

  await expect(
    page.getByRole("heading", { name: "Payments, made clearer." }),
  ).toBeVisible()
  await expect(
    page.getByRole("link", { name: /Go to merchant sign[- ]in/i }),
  ).toHaveAttribute("href", /\/login/)

  const sectionLinks = page.locator(".drpay-nav-links a")
  await expect(sectionLinks).toHaveCount(3)
  expect(
    await sectionLinks.evaluateAll((links) =>
      links.map((link) => {
        const target = document.querySelector(link.getAttribute("href") ?? "")
        return {
          label: link.textContent?.trim(),
          targetExists: target !== null,
        }
      }),
    ),
  ).toEqual([
    { label: "Payment methods", targetExists: true },
    { label: "Platform", targetExists: true },
    { label: "Getting started", targetExists: true },
  ])
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", {
      name: "Join Google Play testing",
    }),
  ).toHaveAttribute("href", "https://play.google.com/apps/testing/com.paypulse.live")
  const apkLinks = page.getByRole("link", { name: "Download PayPulse Live APK" })
  await expect(apkLinks).toHaveCount(3)
  for (const apkLink of await apkLinks.all()) {
    await expect(apkLink).toHaveAttribute("href", "/drpay-live.apk")
    await expect(apkLink).toHaveAttribute("download", "paypulse-live.apk")
  }
  await expect(
    page.getByText(/Track incoming payments, review account activity/),
  ).toBeVisible()

  const transferScreens = page.locator(".drpay-phone-frame img")
  await expect(transferScreens).toHaveCount(2)
  await expect
    .poll(() =>
      transferScreens.evaluateAll((images) =>
        images.every(
          (image) =>
            image instanceof HTMLImageElement &&
            image.complete &&
            image.naturalWidth > 0,
        ),
      ),
    )
    .toBe(true)

  await expect(
    page.getByRole("img", { name: "PayPulse bank and wallet selection screen" }),
  ).toHaveAttribute("src", "/IMG_20261101_183405_701.jpg")
  await expect(
    page.getByRole("img", {
      name: "PayPulse transfer form with recipient and amount fields",
    }),
  ).toHaveAttribute("src", "/IMG_20261101_183405_888.jpg")

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole("button", { name: "Open menu" }).click()
  await page
    .locator("#drpay-nav-panel")
    .getByRole("link", { name: "Getting started" })
    .click()
  await expect(page.locator("#drpay-nav-panel")).toHaveAttribute("data-open", "false")
  await expect(
    page.getByRole("heading", { name: "A considered start. A clearer day." }),
  ).toBeVisible()

  await page.emulateMedia({ reducedMotion: "reduce" })
  await expect(
    page.getByRole("heading", { name: "Payments, made clearer." }),
  ).toBeVisible()
  await expect(page.locator(".drpay-phone-frame img")).toHaveCount(2)
})
