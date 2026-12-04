export type TransferQrDetails = {
  bank: string
  accountNumber: string
  fullName?: string
  amount?: number
  channel?: "INSTAPAY" | "PESONET"
}

export type MerchantPaymentFields = {
  institutionCode: string
  merchantId: string
  merchantCreditAccountNumber: string
  proxyNotifyFlag: string
  merchantCategoryCode: string
  storeLabel?: string
  loyaltyNumber?: string
  referenceLabel?: string
  terminalLabel?: string
  additionalAcquirerInformation?: string
}

export type MerchantQrDetails = {
  payment?: MerchantPaymentFields
  unsupportedReason?: string
  merchantName?: string
  merchantId?: string
  amount?: number
  currency?: string
  city?: string
  reference?: string
}

export type ScannedQrPayload = { type: "p2p"; transfer: TransferQrDetails } | {
  type: "p2m"
  merchant: MerchantQrDetails
}

const qrPhP2pGui = "com.p2pqrpay"
const qrPhP2mGuis = new Set(["com.p2mqrpay", "ph.ppmi.p2m", "com.qrph.p2m"])
const currencyNames: Record<string, string> = { "608": "PHP" }
const aliases = {
  bank: [
    "bank",
    "bankname",
    "bankcode",
    "institution",
    "institutioncode",
    "destinationbank",
  ],
  accountNumber: [
    "account",
    "accountnumber",
    "accountno",
    "recipientaccount",
    "recipientaccountnumber",
  ],
  fullName: [
    "name",
    "fullname",
    "beneficiary",
    "beneficiaryname",
    "recipient",
    "recipientname",
  ],
  amount: ["amount", "transferamount"],
  channel: ["channel", "rail"],
} as const

function normalizeKey(key: string) {
  return key.toLowerCase().replace(/[^a-z]/g, "")
}

function findValue(record: Record<string, unknown>, keys: readonly string[]) {
  for (const [key, value] of Object.entries(record)) {
    if (
      keys.includes(normalizeKey(key)) &&
      (typeof value === "string" || typeof value === "number")
    ) {
      return String(value).trim()
    }
  }
}

function parseRecord(
  record: Record<string, unknown>,
): TransferQrDetails | undefined {
  const nested = ["transfer", "recipient", "beneficiary", "data"].flatMap(
    (key) => {
      const value = record[key]
      return value && typeof value === "object" && !Array.isArray(value)
        ? [value as Record<string, unknown>]
        : []
    },
  )
  const source = { ...record, ...Object.assign({}, ...nested) }
  const bank = findValue(source, aliases.bank)
  const accountNumber = findValue(source, aliases.accountNumber)
  const fullName = findValue(source, aliases.fullName)
  if (!bank || !accountNumber) return undefined

  const rawAmount = findValue(source, aliases.amount)
  const amount = rawAmount ? Number(rawAmount.replace(/,/g, "")) : undefined
  const rawChannel = findValue(source, aliases.channel)?.toUpperCase()
  return {
    bank,
    accountNumber,
    ...(fullName ? { fullName } : {}),
    ...(amount !== undefined && Number.isFinite(amount) && amount > 0
      ? { amount }
      : {}),
    ...(rawChannel === "INSTAPAY" || rawChannel === "PESONET"
      ? { channel: rawChannel }
      : {}),
  }
}

function parseEmvTlv(payload: string): Map<string, string> | undefined {
  const fields = new Map<string, string>()
  const bytes = new TextEncoder().encode(payload)
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let offset = 0
  while (offset < bytes.length) {
    if (offset + 4 > bytes.length) return undefined
    let tag: string
    let lengthValue: string
    try {
      tag = decoder.decode(bytes.subarray(offset, offset + 2))
      lengthValue = decoder.decode(bytes.subarray(offset + 2, offset + 4))
    } catch {
      return undefined
    }
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lengthValue)) return undefined
    const length = Number(lengthValue)
    const valueStart = offset + 4
    const valueEnd = valueStart + length
    if (valueEnd > bytes.length) return undefined
    if (fields.has(tag)) return undefined
    try {
      fields.set(tag, decoder.decode(bytes.subarray(valueStart, valueEnd)))
    } catch {
      return undefined
    }
    offset = valueEnd
  }
  return fields
}

function validQrChecksum(payload: string): boolean {
  if (!/6304[0-9a-fA-F]{4}$/.test(payload)) return false
  const expected = payload.slice(-4).toUpperCase()
  let crc = 0xffff
  for (const byte of new TextEncoder().encode(payload.slice(0, -4))) {
    crc ^= byte << 8
    for (let bit = 0; bit < 8; bit++) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff
    }
  }
  return crc.toString(16).padStart(4, "0").toUpperCase() === expected
}

function parseQrPh(payload: string): ScannedQrPayload | undefined {
  if (!validQrChecksum(payload)) return undefined
  const fields = parseEmvTlv(payload)
  if (!fields) return undefined
  if (fields.get("00") !== "01" || fields.get("53") !== "608") return undefined
  const rawQrAmount = fields.get("54")
  if (rawQrAmount !== undefined &&
      (!/^\d+(?:\.\d{1,2})?$/.test(rawQrAmount) || Number(rawQrAmount) <= 0))
    return undefined
  const accountTemplates = [...fields.entries()]
    .filter(([tag]) => Number(tag) >= 26 && Number(tag) <= 51)
    .map(([, value]) => parseEmvTlv(value))
  const p2pTemplate = accountTemplates.find(
    (candidate) => candidate?.get("00")?.toLowerCase() === qrPhP2pGui,
  )
  if (p2pTemplate) {
    const bank = p2pTemplate.get("01")?.trim().toUpperCase()
    const accountNumber = ["04", "03", "02", "05"]
      .map((tag) => p2pTemplate.get(tag)?.trim())
      .find((value) => value && /^\d{6,24}$/.test(value))
    if (!bank || !accountNumber) return undefined

    const rawAmount = fields.get("54")
    const amount = rawAmount ? Number(rawAmount) : undefined
    const fullName = fields.get("59")?.trim()
    return {
      type: "p2p",
      transfer: {
        bank,
        accountNumber,
        ...(fullName ? { fullName } : {}),
        ...(amount !== undefined && Number.isFinite(amount) && amount > 0
          ? { amount }
          : {}),
      },
    }
  }

  const p2mTemplate = accountTemplates.find((candidate) => {
    const gui = candidate?.get("00")?.toLowerCase()
    if (!gui) return false
    if (qrPhP2mGuis.has(gui) || gui.includes("p2m")) return true

    const merchantTemplate =
      gui === "com.qrph" ||
      gui.startsWith("com.qrph.") ||
      gui.startsWith("ph.ppmi.") ||
      gui.includes("qrph")
    const hasMerchantId = ["01", "02", "03"].some((tag) =>
      Boolean(candidate?.get(tag)?.trim()),
    )
    return Boolean(merchantTemplate && hasMerchantId)
  })
  if (!p2mTemplate) return undefined

  const nestedAdditionalData = parseEmvTlv(fields.get("62") || "")
  const rawAmount = fields.get("54")
  const amount = rawAmount ? Number(rawAmount) : undefined
  const merchantId = ["02", "01", "03"]
    .map((tag) => p2mTemplate.get(tag)?.trim())
    .find(Boolean)
  const merchantName = fields.get("59")?.trim()
  const currencyCode = fields.get("53")
  const city = fields.get("60")?.trim()
  const reference = nestedAdditionalData?.get("05")?.trim()
  const text = (value?: string) => {
    const trimmed = value?.trim()
    return trimmed ? trimmed : undefined
  }
  const acquirer = parseEmvTlv(fields.get("88") || "")
  const institutionCode = text(p2mTemplate.get("01"))
  const paymentMerchantId = text(p2mTemplate.get("03"))
  const merchantCreditAccountNumber = text(p2mTemplate.get("04"))
  const proxyNotifyFlag = text(p2mTemplate.get("05"))
  const merchantCategoryCode = text(fields.get("52"))
  const optional = {
    storeLabel: text(nestedAdditionalData?.get("03")),
    loyaltyNumber: text(nestedAdditionalData?.get("04")),
    referenceLabel: text(nestedAdditionalData?.get("05")),
    terminalLabel: text(nestedAdditionalData?.get("07")),
    additionalAcquirerInformation: text(acquirer?.get("01")),
  }
  const payment =
    institutionCode &&
    paymentMerchantId &&
    merchantCreditAccountNumber &&
    proxyNotifyFlag &&
    merchantCategoryCode
      ? {
          institutionCode,
          merchantId: paymentMerchantId,
          merchantCreditAccountNumber,
          proxyNotifyFlag,
          merchantCategoryCode,
          ...Object.fromEntries(
            Object.entries(optional).filter(([, value]) => value),
          ),
        }
      : undefined
  const hasTipOrFee = ["55", "56", "57"].some((tag) => fields.has(tag))
  const unsupportedReason = !payment
    ? "This merchant QR does not include the details needed to pay from PayPulse."
    : hasTipOrFee
      ? "This merchant QR requires a tip or convenience fee, which PayPulse cannot pay yet."
      : undefined
  return {
    type: "p2m",
    merchant: {
      ...(payment ? { payment } : {}),
      ...(unsupportedReason ? { unsupportedReason } : {}),
      ...(merchantName ? { merchantName } : {}),
      ...(payment?.merchantId || merchantId
        ? { merchantId: payment?.merchantId || merchantId }
        : {}),
      ...(amount !== undefined && Number.isFinite(amount) && amount > 0
        ? { amount }
        : {}),
      ...(currencyCode
        ? { currency: currencyNames[currencyCode] || currencyCode }
        : {}),
      ...(city ? { city } : {}),
      ...(reference ? { reference } : {}),
    },
  }
}

export function parseScannedQr(payload: string): ScannedQrPayload | undefined {
  const qrPhDetails = parseQrPh(payload.trim())
  if (qrPhDetails) return qrPhDetails

  try {
    const value: unknown = JSON.parse(payload)
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const details = parseRecord(value as Record<string, unknown>)
      return details ? { type: "p2p", transfer: details } : undefined
    }
  } catch {
    // Try URL query parameters below.
  }

  try {
    const url = new URL(payload)
    const details = parseRecord(Object.fromEntries(url.searchParams.entries()))
    return details ? { type: "p2p", transfer: details } : undefined
  } catch {
    return undefined
  }
}
