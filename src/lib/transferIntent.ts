type IntentRecord = {
  scope: string
  fingerprint: string
  key: string
  submitted: boolean
}

export type TransferIntent = IntentRecord

const databaseName = "paypulse-transfer-intents"
const storeName = "intents"

async function digest(value: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: "scope" })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error("Could not open transfer protection."))
    request.onblocked = () => reject(new Error("Transfer protection is unavailable in another tab."))
  })
}

function updateIntent<T>(
  scope: string,
  update: (current: IntentRecord | undefined, store: IDBObjectStore) => T,
): Promise<T> {
  return openDatabase().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(storeName, "readwrite")
        const store = transaction.objectStore(storeName)
        const request = store.get(scope)
        let value: T
        let failure: unknown
        request.onsuccess = () => {
          try {
            value = update(request.result as IntentRecord | undefined, store)
          } catch (error) {
            failure = error
            transaction.abort()
          }
        }
        transaction.oncomplete = () => {
          database.close()
          resolve(value)
        }
        transaction.onabort = transaction.onerror = () => {
          database.close()
          reject(failure || transaction.error || new Error("Could not save transfer protection."))
        }
      }),
  )
}

export async function acquireTransferIntent(
  merchantEmail: string,
  environment: string,
  details: unknown,
): Promise<TransferIntent> {
  const scope = await digest(JSON.stringify([environment, merchantEmail.trim().toLowerCase()]))
  const fingerprint = await digest(JSON.stringify(details))
  return updateIntent(scope, (current, store) => {
    if (current?.fingerprint === fingerprint) return current
    if (current?.submitted) {
      throw new Error(
        "A previous transfer may still be processing. Retry it with the same details or contact support before starting another transfer.",
      )
    }
    const intent = { scope, fingerprint, key: crypto.randomUUID(), submitted: false }
    store.put(intent)
    return intent
  })
}

export function markTransferIntentSubmitted(intent: TransferIntent): Promise<void> {
  return updateIntent(intent.scope, (current, store) => {
    if (!current || current.key !== intent.key || current.fingerprint !== intent.fingerprint) {
      throw new Error("Transfer details changed. Review and authorize the transfer again.")
    }
    store.put({ ...current, submitted: true })
  })
}

export function clearTransferIntent(intent: TransferIntent): Promise<void> {
  return updateIntent(intent.scope, (current, store) => {
    if (current?.key === intent.key && current.fingerprint === intent.fingerprint)
      store.delete(intent.scope)
  })
}
