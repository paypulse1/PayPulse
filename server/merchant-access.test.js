import { describe, expect, it } from "vitest"
import {
  canUseRestrictedMerchantRoute,
  classifyMerchantAccess,
} from "./access.js"

describe("merchant access policy", () => {
  it("limits pending registrations until approval and activation", () => {
    expect(
      classifyMerchantAccess({
        active: false,
        registrationPending: true,
        kybStatus: "PENDING",
        hasKybProfile: true,
      }),
    ).toBe("restricted")
    expect(
      classifyMerchantAccess({
        active: false,
        registrationPending: true,
        kybStatus: "APPROVED",
        hasKybProfile: true,
      }),
    ).toBe("restricted")
  })

  it("requires approval for accounts with a KYB profile", () => {
    expect(
      classifyMerchantAccess({
        active: true,
        registrationPending: false,
        kybStatus: "IN_REVIEW",
        hasKybProfile: true,
      }),
    ).toBe("restricted")
    expect(
      classifyMerchantAccess({
        active: true,
        registrationPending: false,
        kybStatus: "APPROVED",
        hasKybProfile: true,
      }),
    ).toBe("full")
  })

  it("preserves access for active legacy accounts without a KYB profile", () => {
    expect(
      classifyMerchantAccess({
        active: true,
        registrationPending: false,
        kybStatus: null,
        hasKybProfile: false,
      }),
    ).toBe("full")
    expect(
      classifyMerchantAccess({
        active: false,
        registrationPending: false,
        kybStatus: null,
        hasKybProfile: false,
      }),
    ).toBe("denied")
  })

  it("allows only merchant verification routes while restricted", () => {
    expect(canUseRestrictedMerchantRoute("GET", "/v1/merchant/access")).toBe(
      true,
    )
    expect(canUseRestrictedMerchantRoute("GET", "/v1/kyb")).toBe(true)
    expect(
      canUseRestrictedMerchantRoute("POST", "/v1/kyb/documents/complete"),
    ).toBe(true)
    expect(canUseRestrictedMerchantRoute("POST", "/v1/transfers")).toBe(false)
    expect(canUseRestrictedMerchantRoute("GET", "/v1/wallet/balance")).toBe(
      false,
    )
    expect(canUseRestrictedMerchantRoute("GET", "/v1/api-keys")).toBe(false)
  })
})
