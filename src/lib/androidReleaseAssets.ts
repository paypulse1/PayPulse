export function findAndroidApk<T extends { name?: string }>(
  assets: T[] | undefined,
  live: boolean,
): T | undefined {
  const names = live ? ["paypulse-live.apk", "drpay-live.apk"] : ["paypulse.apk", "drpay.apk"]
  return names.map((name) => assets?.find((asset) => asset.name === name)).find(Boolean)
}
