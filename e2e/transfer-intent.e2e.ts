import { expect, test } from "@playwright/test"

test("transfer intent claims are atomic across tabs", async ({ context }) => {
  const first = await context.newPage()
  const second = await context.newPage()
  await Promise.all([first.goto("/"), second.goto("/")])
  const email = `intent-${Date.now()}@example.test`
  const acquire = (page: typeof first, amount: number) =>
    page.evaluate(async ({ email, amount }) => {
      // @ts-expect-error Vite serves this module to the browser.
      const { acquireTransferIntent } = await import("/src/lib/transferIntent.ts")
      return acquireTransferIntent(email, "sandbox", ["test-transfer", { amount }])
    }, { email, amount })

  const [a, b] = await Promise.all([acquire(first, 100), acquire(second, 100)])
  expect(a.key).toBe(b.key)
  await first.evaluate(async (intent) => {
    // @ts-expect-error Vite serves this module to the browser.
    const { markTransferIntentSubmitted } = await import("/src/lib/transferIntent.ts")
    await markTransferIntentSubmitted(intent)
  }, a)
  await expect(acquire(second, 101)).rejects.toThrow(/previous transfer may still be processing/i)
  const retry = await acquire(second, 100)
  expect(retry.key).toBe(a.key)
  await second.evaluate(async (intent) => {
    // @ts-expect-error Vite serves this module to the browser.
    const { clearTransferIntent } = await import("/src/lib/transferIntent.ts")
    await clearTransferIntent(intent)
  }, retry)
  expect((await acquire(first, 101)).key).not.toBe(a.key)
})
