import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import MarketingLink from "./MarketingLink"
import { downloadLinks } from "./content"

it("keeps the existing APK URL while suggesting the PayPulse filename", () => {
  const html = renderToStaticMarkup(<MarketingLink link={downloadLinks.apk} />)
  expect(html).toContain('href="/drpay-live.apk"')
  expect(html).toContain('download="paypulse-live.apk"')
})
