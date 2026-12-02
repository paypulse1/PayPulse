import { expect, test, type Page } from "@playwright/test"

// Run in order within one worker: many parallel first loads of the dev server
// make the checkout chunk load unreliably.
test.describe.configure({ mode: "default" })

const checkoutCode = "e2echeckoutcode0123456789abcdefghijklmno"
const checkoutApi = "https://api.drp.test/v1/public/checkout/**"

type CheckoutFixture = Record<string, unknown>

const pendingCheckout: CheckoutFixture = {
  title: "Test invoice",
  referenceNo: "DRP-E2E-CHECKOUT",
  amount: 125,
  currency: "PHP",
  status: "PENDING",
  statusCheckUnavailable: false,
  qrCode: "sample-qr-payload",
  isTaxInvoice: false,
  institutionName: "Test Bank",
  checkoutInstructions:
    "Open your bank app.\nScan the QR code.\nConfirm the PHP amount.",
}

/** Serves each fixture in order; the last one repeats for later polls. */
async function mockCheckout(page: Page, ...fixtures: CheckoutFixture[]) {
  const calls = { count: 0 }
  await page.route(checkoutApi, async (route) => {
    const fixture = fixtures[Math.min(calls.count, fixtures.length - 1)]
    calls.count += 1
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(fixture),
    })
  })
  return calls
}

const openCheckout = (page: Page) => page.goto(`/checkout/${checkoutCode}`)
const howToPay = (page: Page) => page.getByRole("heading", { name: "How to pay" })
const qrCode = (page: Page) =>
  page.getByRole("img", { name: "Scan this QRPH payment code" })

test("customer can view a hosted PHP checkout and payment instructions", async ({
  page,
}) => {
  const calls = await mockCheckout(page, pendingCheckout)
  await openCheckout(page)

  await expect(page.getByRole("heading", { name: "Test invoice" })).toBeVisible()
  await expect(page.getByText("PHP 125.00")).toBeVisible()
  await expect(page.getByRole("status")).toContainText("Waiting for payment")
  await expect(qrCode(page)).toBeVisible()
  await expect(page.getByText("Confirm the PHP amount.")).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Copy payment reference" }),
  ).toContainText("DRP-E2E-CHECKOUT")
  expect(calls.count).toBe(1)
})

test("formats large amounts and falls back to default bank instructions", async ({
  page,
}) => {
  await mockCheckout(page, {
    ...pendingCheckout,
    amount: 1234567.5,
    checkoutInstructions: undefined,
    institutionName: undefined,
  })
  await openCheckout(page)

  await expect(page.getByText("PHP 1,234,567.50")).toBeVisible()
  await expect(page.getByText("Pay the exact amount shown in PHP.")).toBeVisible()
  const steps = page.locator(".checkout-instructions ol li")
  await expect(steps).toHaveText([
    "Open your bank or supported banking app.",
    "Open your bank QR scanner and scan the code above.",
    "Confirm the PHP amount before completing payment.",
  ])
})

const terminalStates = [
  {
    status: "EXECUTED",
    label: "Payment received",
    message: "Thank you. Your payment is confirmed.",
    statusClass: "checkout-status-paid",
  },
  {
    status: "MANUALLY_PAID",
    label: "Payment confirmed by the merchant",
    message: "The merchant has verified and confirmed your payment.",
    statusClass: "checkout-status-paid",
  },
  {
    status: "EXPIRED",
    label: "This checkout has expired",
    message: "Ask the merchant for a new payment request.",
    statusClass: "checkout-status-terminal",
  },
  {
    status: "CANCELED",
    label: "Payment was not completed",
    message: "This payment request is no longer active.",
    statusClass: "checkout-status-terminal",
  },
  {
    status: "REJECTED",
    label: "Payment was not completed",
    message: "This payment request is no longer active.",
    statusClass: "checkout-status-terminal",
  },
]

for (const state of terminalStates) {
  test(`${state.status} checkout shows its final state without payment steps`, async ({
    page,
  }) => {
    await mockCheckout(page, {
      ...pendingCheckout,
      status: state.status,
      statusCheckUnavailable: true,
    })
    await openCheckout(page)

    const status = page.locator(".checkout-status")
    await expect(status).toHaveText(state.label)
    await expect(status).toHaveClass(new RegExp(state.statusClass))
    await expect(page.getByText(state.message)).toBeVisible()
    await expect(qrCode(page)).toHaveCount(0)
    await expect(howToPay(page)).toHaveCount(0)
    await expect(page.locator(".checkout-status-note")).toHaveCount(0)
    await expect(
      page.getByRole("button", { name: "Copy payment reference" }),
    ).toContainText("DRP-E2E-CHECKOUT")
  })
}

test("explains a temporary status outage while keeping the QR available", async ({
  page,
}) => {
  await mockCheckout(page, { ...pendingCheckout, statusCheckUnavailable: true })
  await openCheckout(page)

  const status = page.locator(".checkout-status")
  await expect(status).toHaveText("Payment status is temporarily unavailable")
  await expect(status).toHaveClass(/checkout-status-warning/)
  await expect(page.locator(".checkout-status-note")).toContainText(
    "Do not submit a second payment.",
  )
  await expect(qrCode(page)).toBeVisible()
  await expect(howToPay(page)).toBeVisible()
})

test("polls every 10 seconds and switches to the paid state", async ({ page }) => {
  await page.clock.install()
  const calls = await mockCheckout(page, pendingCheckout, {
    ...pendingCheckout,
    status: "EXECUTED",
  })
  await openCheckout(page)
  await expect(page.locator(".checkout-status")).toHaveText("Waiting for payment")
  expect(calls.count).toBe(1)

  await page.clock.runFor(9_000)
  expect(calls.count).toBe(1)
  await page.clock.runFor(1_000)
  await expect(page.locator(".checkout-status")).toHaveText("Payment received")
  expect(calls.count).toBe(2)
  await expect(qrCode(page)).toHaveCount(0)
})

test("shows an unavailable screen when the checkout cannot be loaded", async ({
  page,
}) => {
  await page.route(checkoutApi, (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: "Checkout not found." }),
    }),
  )
  await openCheckout(page)

  await expect(
    page.getByRole("heading", { name: "Checkout unavailable" }),
  ).toBeVisible()
  await expect(page.locator(".checkout-error p")).not.toBeEmpty()
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible()
  await expect(page.locator(".checkout-summary")).toHaveCount(0)
})

test.describe("payment reference copy", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] })

  test("copies the reference and restores the copy icon", async ({ page }) => {
    await mockCheckout(page, pendingCheckout)
    await openCheckout(page)
    const copy = page.getByRole("button", { name: "Copy payment reference" })
    await expect(copy.locator("svg")).toHaveCount(1)

    await copy.click()
    await expect(copy).toContainText("Copied")
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "DRP-E2E-CHECKOUT",
    )
    await expect(copy).not.toContainText("Copied", { timeout: 4_000 })
    await expect(copy.locator("svg")).toHaveCount(1)
  })
})

test("reports a clipboard failure inline without hiding the checkout", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("denied")) },
    })
  })
  await mockCheckout(page, pendingCheckout)
  await openCheckout(page)

  await page.getByRole("button", { name: "Copy payment reference" }).click()
  await expect(page.locator(".checkout-inline-error")).toHaveText(
    "Could not copy the payment reference. You can select and copy it manually.",
  )
  await expect(page.getByRole("heading", { name: "Test invoice" })).toBeVisible()
})

test("applies only safe merchant branding", async ({ page }) => {
  await page.route("https://cdn.example.test/**", (route) =>
    route.fulfill({ status: 404, body: "" }),
  )
  await mockCheckout(page, {
    ...pendingCheckout,
    brandColor: "#12AB34",
    logoUrl: "https://cdn.example.test/logo.png",
  })
  await openCheckout(page)
  const brand = page.locator(".checkout-brand")
  await expect(brand.locator("> img")).toHaveAttribute(
    "src",
    "https://cdn.example.test/logo.png",
  )
  await expect(brand.locator("> span").first()).toHaveCSS(
    "color",
    "rgb(18, 171, 52)",
  )
})

test("ignores unsafe merchant branding", async ({ page }) => {
  await mockCheckout(page, {
    ...pendingCheckout,
    brandColor: "red; background: url(x)",
    logoUrl: "http://insecure.example.test/logo.png",
  })
  await openCheckout(page)
  const brand = page.locator(".checkout-brand")
  await expect(brand.locator("> img")).toHaveCount(0)
  await expect(brand.locator("> span").first()).not.toHaveAttribute(
    "style",
    /color/,
  )
  await expect(brand).toContainText("Secure checkout")
})

/**
 * Serves a failure or a checkout depending on `api.fail`, which the test flips
 * between steps. Status-based switching (rather than call order) keeps the
 * tests independent of any client-side retry count.
 */
async function mockFlakyCheckout(page: Page, fixture: CheckoutFixture) {
  const api = { fail: true, failures: 0, successes: 0, fixture }
  await page.route(checkoutApi, async (route) => {
    if (api.fail) {
      api.failures += 1
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Checkout service is temporarily unavailable." }),
      })
      return
    }
    api.successes += 1
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(api.fixture),
    })
  })
  return api
}

const unavailableHeading = (page: Page) =>
  page.getByRole("heading", { name: "Checkout unavailable" })

test("Try again reloads a failed checkout and shows it once the request succeeds", async ({
  page,
}) => {
  const api = await mockFlakyCheckout(page, pendingCheckout)
  await openCheckout(page)
  await expect(unavailableHeading(page)).toBeVisible()
  await expect(page.locator(".checkout-error p")).not.toBeEmpty()
  expect(api.failures).toBeGreaterThan(0)
  expect(api.successes).toBe(0)

  api.fail = false
  await Promise.all([
    page.waitForEvent("load"),
    page.getByRole("button", { name: "Try again" }).click(),
  ])

  await expect(page.getByRole("heading", { name: "Test invoice" })).toBeVisible()
  await expect(unavailableHeading(page)).toHaveCount(0)
  await expect(page.locator(".checkout-error")).toHaveCount(0)
  await expect(page.locator(".checkout-status")).toHaveText("Waiting for payment")
  await expect(qrCode(page)).toBeVisible()
  expect(api.successes).toBeGreaterThan(0)
})

test("recovers from a failed first load when a later poll succeeds", async ({
  page,
}) => {
  await page.clock.install()
  const api = await mockFlakyCheckout(page, pendingCheckout)
  await openCheckout(page)
  await expect(unavailableHeading(page)).toBeVisible()
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible()

  api.fail = false
  await page.clock.runFor(10_000)

  await expect(page.getByRole("heading", { name: "Test invoice" })).toBeVisible()
  await expect(unavailableHeading(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0)
  await expect(page.locator(".checkout-inline-error")).toHaveCount(0)
  await expect(qrCode(page)).toBeVisible()
  expect(api.successes).toBeGreaterThan(0)
})

test("keeps a loaded checkout through a failed poll and clears the error when polling recovers", async ({
  page,
}) => {
  await page.clock.install()
  const api = await mockFlakyCheckout(page, pendingCheckout)
  api.fail = false
  await openCheckout(page)
  await expect(page.locator(".checkout-status")).toHaveText("Waiting for payment")

  api.fail = true
  await page.clock.runFor(10_000)
  const inlineError = page.locator(".checkout-inline-error")
  await expect(inlineError).toBeVisible()
  await expect(inlineError).not.toBeEmpty()
  await expect(page.getByRole("heading", { name: "Test invoice" })).toBeVisible()
  await expect(qrCode(page)).toBeVisible()
  await expect(unavailableHeading(page)).toHaveCount(0)

  api.fail = false
  api.fixture = { ...pendingCheckout, status: "EXECUTED" }
  await page.clock.runFor(10_000)
  await expect(page.locator(".checkout-status")).toHaveText("Payment received")
  await expect(inlineError).toHaveCount(0)
  await expect(qrCode(page)).toHaveCount(0)
})

test("footer keeps trust badges and customer, legal and support links", async ({
  page,
}) => {
  await mockCheckout(page, pendingCheckout)
  await openCheckout(page)
  const badges = page.getByRole("group", {
    name: "Security and regulatory badges",
  })
  await expect(badges.getByRole("img")).toHaveCount(3)
  const links = page.getByRole("navigation", {
    name: "Customer, legal and support",
  })
  await expect(links.getByRole("link")).toHaveText([
    "Customer history",
    "Privacy",
    "Terms",
    "Contact",
  ])
})
