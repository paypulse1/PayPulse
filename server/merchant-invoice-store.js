import { randomUUID } from "node:crypto"
import { postBalancedJournal } from "./accounting.js"
import { calculateMerchantInvoice, merchantBillingMonth } from "./merchant-invoice.js"
import { verifyInvoiceStepUp } from "./merchant-invoice-security.js"
import { formatMinorUnits, parseMinorUnits } from "./money.js"

// Call these functions within the same explicit transaction as the source ledger change.
export const merchantInvoiceSchema = `
  CREATE TABLE IF NOT EXISTS merchant_fee_billing_state (
    merchant_email TEXT PRIMARY KEY REFERENCES merchant_accounts(email) ON UPDATE CASCADE,
    first_month TEXT NOT NULL CHECK (first_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    last_month TEXT CHECK (last_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    carry_forward NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (carry_forward <= 0)
  );
  CREATE TABLE IF NOT EXISTS merchant_fee_collection_classifications (
    payment_id UUID PRIMARY KEY REFERENCES payment_links(id) ON DELETE RESTRICT,
    merchant_email TEXT NOT NULL REFERENCES merchant_accounts(email) ON UPDATE CASCADE,
    fee_model TEXT NOT NULL CHECK (fee_model IN ('LEGACY', 'INVOICE')),
    classified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    occurred_at TIMESTAMPTZ NOT NULL
  );
  CREATE TABLE IF NOT EXISTS merchant_fee_invoices (
    id UUID PRIMARY KEY,
    merchant_email TEXT NOT NULL REFERENCES merchant_accounts(email) ON UPDATE CASCADE,
    billing_month TEXT NOT NULL CHECK (billing_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    reference TEXT NOT NULL UNIQUE,
    collections NUMERIC(18, 2) NOT NULL CHECK (collections >= 0),
    refunds NUMERIC(18, 2) NOT NULL CHECK (refunds >= 0),
    adjustments NUMERIC(18, 2) NOT NULL,
    opening_carry NUMERIC(18, 2) NOT NULL CHECK (opening_carry <= 0),
    net_collections NUMERIC(18, 2) NOT NULL,
    closing_carry NUMERIC(18, 2) NOT NULL CHECK (closing_carry <= 0),
    amount_due NUMERIC(18, 2) NOT NULL CHECK (amount_due >= 0),
    issued_at TIMESTAMPTZ NOT NULL,
    due_at TIMESTAMPTZ NOT NULL,
    UNIQUE (merchant_email, billing_month)
  );
  CREATE TABLE IF NOT EXISTS merchant_fee_events (
    id UUID PRIMARY KEY,
    merchant_email TEXT NOT NULL REFERENCES merchant_accounts(email) ON UPDATE CASCADE,
    source_type TEXT NOT NULL,
    source_id UUID NOT NULL,
    collection_source_id UUID,
    refund_source_id UUID,
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    occurred_at TIMESTAMPTZ NOT NULL,
    billing_month TEXT NOT NULL CHECK (billing_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    invoice_id UUID REFERENCES merchant_fee_invoices(id),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT merchant_fee_event_source_type_check CHECK (source_type IN ('COLLECTION', 'REFUND', 'REFUND_REVERSAL')),
    CONSTRAINT merchant_fee_event_links_check CHECK (
      (source_type = 'COLLECTION' AND collection_source_id IS NULL AND refund_source_id IS NULL)
      OR (source_type = 'REFUND' AND collection_source_id IS NOT NULL AND refund_source_id IS NULL)
      OR (source_type = 'REFUND_REVERSAL' AND collection_source_id IS NOT NULL AND refund_source_id IS NOT NULL)
    ),
    UNIQUE (source_type, source_id)
  );
  ALTER TABLE merchant_fee_events ADD COLUMN IF NOT EXISTS refund_source_id UUID;
  ALTER TABLE merchant_fee_events DROP CONSTRAINT IF EXISTS merchant_fee_events_source_type_check;
  ALTER TABLE merchant_fee_events DROP CONSTRAINT IF EXISTS merchant_fee_events_check;
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'merchant_fee_events'::regclass AND conname = 'merchant_fee_event_source_type_check') THEN
      ALTER TABLE merchant_fee_events ADD CONSTRAINT merchant_fee_event_source_type_check CHECK (source_type IN ('COLLECTION', 'REFUND', 'REFUND_REVERSAL'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'merchant_fee_events'::regclass AND conname = 'merchant_fee_event_links_check') THEN
      ALTER TABLE merchant_fee_events ADD CONSTRAINT merchant_fee_event_links_check CHECK (
        (source_type = 'COLLECTION' AND collection_source_id IS NULL AND refund_source_id IS NULL)
        OR (source_type = 'REFUND' AND collection_source_id IS NOT NULL AND refund_source_id IS NULL)
        OR (source_type = 'REFUND_REVERSAL' AND collection_source_id IS NOT NULL AND refund_source_id IS NOT NULL)
      );
    END IF;
  END;
  $$;
  CREATE UNIQUE INDEX IF NOT EXISTS merchant_fee_event_refund_reversal_idx
    ON merchant_fee_events (refund_source_id) WHERE source_type = 'REFUND_REVERSAL';
  CREATE INDEX IF NOT EXISTS merchant_fee_events_unbilled_idx
    ON merchant_fee_events (merchant_email, billing_month) WHERE invoice_id IS NULL;
  CREATE TABLE IF NOT EXISTS merchant_fee_invoice_email_outbox (
    invoice_id UUID PRIMARY KEY REFERENCES merchant_fee_invoices(id),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ,
    claimed_by UUID,
    claimed_until TIMESTAMPTZ,
    last_error TEXT,
    delivery_payload JSONB,
    first_attempt_at TIMESTAMPTZ,
    manual_review_at TIMESTAMPTZ,
    delivery_generation INTEGER NOT NULL DEFAULT 0 CHECK (delivery_generation >= 0)
  );
  ALTER TABLE merchant_fee_invoice_email_outbox ADD COLUMN IF NOT EXISTS delivery_payload JSONB;
  ALTER TABLE merchant_fee_invoice_email_outbox ADD COLUMN IF NOT EXISTS first_attempt_at TIMESTAMPTZ;
  ALTER TABLE merchant_fee_invoice_email_outbox ADD COLUMN IF NOT EXISTS manual_review_at TIMESTAMPTZ;
  ALTER TABLE merchant_fee_invoice_email_outbox ADD COLUMN IF NOT EXISTS delivery_generation INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS merchant_fee_invoice_overdue_email_outbox (
    invoice_id UUID PRIMARY KEY REFERENCES merchant_fee_invoices(id),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    claimed_by UUID,
    claimed_until TIMESTAMPTZ,
    last_error TEXT,
    delivery_payload JSONB,
    first_attempt_at TIMESTAMPTZ,
    manual_review_at TIMESTAMPTZ,
    delivery_generation INTEGER NOT NULL DEFAULT 0 CHECK (delivery_generation >= 0)
  );
  ALTER TABLE merchant_fee_invoice_overdue_email_outbox ADD COLUMN IF NOT EXISTS delivery_generation INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS merchant_fee_invoice_email_reviews (
    id UUID PRIMARY KEY,
    invoice_id UUID NOT NULL REFERENCES merchant_fee_invoices(id),
    kind TEXT NOT NULL CHECK (kind IN ('initial', 'overdue')),
    decision TEXT NOT NULL CHECK (decision IN ('accepted', 'retry')),
    evidence TEXT NOT NULL CHECK (LENGTH(BTRIM(evidence)) BETWEEN 10 AND 500),
    actor TEXT NOT NULL,
    approval_request_id UUID UNIQUE,
    delivery_generation INTEGER NOT NULL,
    delivery_payload JSONB,
    first_attempt_at TIMESTAMPTZ,
    last_error TEXT,
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE merchant_fee_invoice_email_reviews ALTER COLUMN approval_request_id DROP NOT NULL;
  CREATE OR REPLACE FUNCTION prevent_merchant_invoice_email_review_change()
  RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    RAISE EXCEPTION 'Merchant invoice email reviews are immutable';
  END;
  $$;
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'merchant_fee_invoice_email_reviews'::regclass
      AND tgname = 'merchant_invoice_email_review_immutable' AND NOT tgisinternal) THEN
      CREATE TRIGGER merchant_invoice_email_review_immutable BEFORE UPDATE OR DELETE
        ON merchant_fee_invoice_email_reviews FOR EACH ROW
        EXECUTE FUNCTION prevent_merchant_invoice_email_review_change();
    END IF;
  END;
  $$;
  CREATE TABLE IF NOT EXISTS merchant_fee_invoice_payments (
    invoice_id UUID PRIMARY KEY REFERENCES merchant_fee_invoices(id),
    merchant_email TEXT NOT NULL REFERENCES merchant_accounts(email) ON UPDATE CASCADE,
    idempotency_key TEXT NOT NULL,
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (merchant_email, idempotency_key)
  );
  CREATE OR REPLACE FUNCTION protect_merchant_invoice_records()
  RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Merchant invoice financial records cannot be deleted';
    END IF;
    IF NEW.merchant_email IS DISTINCT FROM OLD.merchant_email AND pg_trigger_depth() <= 1 THEN
      RAISE EXCEPTION 'Merchant invoice ownership cannot be changed';
    END IF;
    IF TG_TABLE_NAME = 'merchant_fee_collection_classifications' THEN
      IF ROW(NEW.payment_id, NEW.fee_model, NEW.classified_at, NEW.occurred_at)
      IS DISTINCT FROM ROW(OLD.payment_id, OLD.fee_model, OLD.classified_at, OLD.occurred_at) THEN
        RAISE EXCEPTION 'Merchant fee classification is immutable';
      END IF;
    ELSIF TG_TABLE_NAME = 'merchant_fee_invoices' THEN
      IF ROW(NEW.id, NEW.billing_month, NEW.reference, NEW.collections, NEW.refunds,
          NEW.adjustments, NEW.opening_carry, NEW.net_collections, NEW.closing_carry,
          NEW.amount_due, NEW.issued_at, NEW.due_at)
      IS DISTINCT FROM
      ROW(OLD.id, OLD.billing_month, OLD.reference, OLD.collections, OLD.refunds,
          OLD.adjustments, OLD.opening_carry, OLD.net_collections, OLD.closing_carry,
          OLD.amount_due, OLD.issued_at, OLD.due_at) THEN
        RAISE EXCEPTION 'Merchant invoice snapshots are immutable';
      END IF;
    ELSIF TG_TABLE_NAME = 'merchant_fee_invoice_payments' THEN
      IF ROW(NEW.invoice_id, NEW.idempotency_key, NEW.amount, NEW.paid_at)
      IS DISTINCT FROM ROW(OLD.invoice_id, OLD.idempotency_key, OLD.amount, OLD.paid_at) THEN
        RAISE EXCEPTION 'Merchant invoice payments are immutable';
      END IF;
    ELSIF TG_TABLE_NAME = 'merchant_fee_events' THEN
      IF ROW(NEW.id, NEW.source_type, NEW.source_id, NEW.collection_source_id, NEW.refund_source_id, NEW.amount,
          NEW.occurred_at, NEW.billing_month, NEW.recorded_at)
      IS DISTINCT FROM
      ROW(OLD.id, OLD.source_type, OLD.source_id, OLD.collection_source_id, OLD.refund_source_id, OLD.amount,
          OLD.occurred_at, OLD.billing_month, OLD.recorded_at)
      OR (OLD.invoice_id IS NOT NULL AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id) THEN
        RAISE EXCEPTION 'Merchant invoice events are immutable once recorded';
      END IF;
    END IF;
    RETURN NEW;
  END;
  $$;
  DO $$
  DECLARE table_name TEXT;
  BEGIN
    FOREACH table_name IN ARRAY ARRAY['merchant_fee_collection_classifications', 'merchant_fee_invoices', 'merchant_fee_events', 'merchant_fee_invoice_payments']
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgrelid = table_name::regclass
          AND tgname = 'merchant_invoice_record_immutable' AND NOT tgisinternal
      ) THEN
        EXECUTE format('CREATE TRIGGER merchant_invoice_record_immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION protect_merchant_invoice_records()', table_name);
      END IF;
    END LOOP;
  END;
  $$;
`

function nextMonth(month) {
  const [year, value] = month.split("-").map(Number)
  return value === 12
    ? `${String(year + 1).padStart(4, "0")}-01`
    : `${String(year).padStart(4, "0")}-${String(value + 1).padStart(2, "0")}`
}

function validMonth(month) {
  return typeof month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) &&
    month >= "0001-01" && month <= "9998-12"
}

async function lockMerchant(client, merchantEmail) {
  const result = await client.query(
    "SELECT email FROM merchant_accounts WHERE email = $1 FOR UPDATE",
    [merchantEmail],
  )
  if (!result.rowCount) throw new Error("The merchant account does not exist.")
}

export async function initializeMerchantFeeBilling(client, merchantEmail, firstMonth) {
  if (!validMonth(firstMonth)) throw new Error("The billing start month is invalid.")
  await lockMerchant(client, merchantEmail)
  const result = await client.query(
    `INSERT INTO merchant_fee_billing_state (merchant_email, first_month)
     VALUES ($1, $2) ON CONFLICT (merchant_email) DO NOTHING`,
    [merchantEmail, firstMonth],
  )
  if (!result.rowCount) {
    const existing = await client.query(
      "SELECT first_month FROM merchant_fee_billing_state WHERE merchant_email = $1",
      [merchantEmail],
    )
    if (existing.rows[0].first_month !== firstMonth)
      throw new Error("The merchant billing start month cannot be changed.")
  }
}

export async function recordMerchantFeeEvent(client, event) {
  if (!["COLLECTION", "REFUND", "REFUND_REVERSAL"].includes(event.sourceType))
    throw new Error("The merchant fee event type is invalid.")
  if ((event.sourceType !== "COLLECTION") !== Boolean(event.collectionSourceId) ||
      (event.sourceType === "REFUND_REVERSAL") !== Boolean(event.refundSourceId))
    throw new Error("Refund events must identify their eligible collection and reversal.")
  const amount = parseMinorUnits(event.amount)
  if (amount <= 0n) throw new Error("The merchant fee event amount is invalid.")
  const timestamp = new Date(event.occurredAt)
  if (!Number.isFinite(timestamp.getTime())) throw new Error("The merchant fee event timestamp is invalid.")
  const month = merchantBillingMonth(timestamp)
  await lockMerchant(client, event.merchantEmail)
  const state = await client.query(
    "SELECT first_month FROM merchant_fee_billing_state WHERE merchant_email = $1",
    [event.merchantEmail],
  )
  if (!state.rowCount || month < state.rows[0].first_month)
    throw new Error("The event is outside the merchant's invoice billing period.")
  const prior = await client.query(
    `SELECT id, merchant_email, collection_source_id, refund_source_id, amount::text, occurred_at
     FROM merchant_fee_events WHERE source_type = $1 AND source_id = $2`,
    [event.sourceType, event.sourceId],
  )
  if (prior.rowCount) {
    const row = prior.rows[0]
    if (row.merchant_email !== event.merchantEmail ||
        row.collection_source_id !== (event.collectionSourceId || null) ||
        row.refund_source_id !== (event.refundSourceId || null) ||
        parseMinorUnits(row.amount) !== amount ||
        new Date(row.occurred_at).getTime() !== timestamp.getTime())
      throw new Error("The merchant fee event conflicts with an existing event.")
    return { id: row.id, created: false }
  }
  if (event.sourceType === "REFUND") {
    const collection = await client.query(
      `SELECT collection.amount::text, collection.occurred_at,
         COALESCE((SELECT SUM(refund.amount) FROM merchant_fee_events refund
           WHERE refund.source_type = 'REFUND'
             AND refund.collection_source_id = collection.source_id
             AND refund.source_id <> $3
             AND NOT EXISTS (SELECT 1 FROM merchant_fee_events reversal
               WHERE reversal.source_type = 'REFUND_REVERSAL'
                 AND reversal.refund_source_id = refund.source_id)), 0)::text AS refunded
       FROM merchant_fee_events collection
       WHERE collection.merchant_email = $1 AND collection.source_type = 'COLLECTION'
         AND collection.source_id = $2`,
      [event.merchantEmail, event.collectionSourceId, event.sourceId],
    )
    if (!collection.rowCount ||
        amount + parseMinorUnits(collection.rows[0].refunded) > parseMinorUnits(collection.rows[0].amount) ||
        timestamp < new Date(collection.rows[0].occurred_at)) {
      throw new Error("The refund does not match an eligible collection.")
    }
  }
  if (event.sourceType === "REFUND_REVERSAL") {
    const refund = await client.query(
      `SELECT amount::text, occurred_at, collection_source_id FROM merchant_fee_events
       WHERE merchant_email = $1 AND source_type = 'REFUND' AND source_id = $2`,
      [event.merchantEmail, event.refundSourceId],
    )
    if (!refund.rowCount || refund.rows[0].collection_source_id !== event.collectionSourceId ||
        parseMinorUnits(refund.rows[0].amount) !== amount ||
        timestamp < new Date(refund.rows[0].occurred_at))
      throw new Error("The reversal does not match an eligible refund.")
  }
  const inserted = await client.query(
    `INSERT INTO merchant_fee_events
       (id, merchant_email, source_type, source_id, collection_source_id, refund_source_id, amount, occurred_at, billing_month)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (source_type, source_id) DO NOTHING RETURNING id`,
    [randomUUID(), event.merchantEmail, event.sourceType, event.sourceId,
      event.collectionSourceId || null, event.refundSourceId || null, formatMinorUnits(amount), timestamp.toISOString(), month],
  )
  if (inserted.rowCount) return { id: inserted.rows[0].id, created: true }
  const existing = await client.query(
    `SELECT id, merchant_email, collection_source_id, refund_source_id, amount::text, occurred_at
     FROM merchant_fee_events WHERE source_type = $1 AND source_id = $2`,
    [event.sourceType, event.sourceId],
  )
  const row = existing.rows[0]
  if (!row || row.merchant_email !== event.merchantEmail ||
      row.collection_source_id !== (event.collectionSourceId || null) ||
      row.refund_source_id !== (event.refundSourceId || null) ||
      parseMinorUnits(row.amount) !== amount ||
      new Date(row.occurred_at).getTime() !== timestamp.getTime()) {
    throw new Error("The merchant fee event conflicts with an existing event.")
  }
  return { id: row.id, created: false }
}

export async function issueMerchantFeeInvoice(client, merchantEmail, month) {
  if (!validMonth(month)) throw new Error("The invoice billing month is invalid.")
  await lockMerchant(client, merchantEmail)
  const currentTime = await client.query("SELECT NOW() AS issued_at")
  const issuedAt = currentTime.rows[0].issued_at
  if (month >= merchantBillingMonth(issuedAt))
    throw new Error("The billing month has not ended.")
  const existing = await client.query(
    "SELECT * FROM merchant_fee_invoices WHERE merchant_email = $1 AND billing_month = $2",
    [merchantEmail, month],
  )
  if (existing.rowCount) return { invoice: existing.rows[0], created: false }
  const stateResult = await client.query(
    "SELECT * FROM merchant_fee_billing_state WHERE merchant_email = $1 FOR UPDATE",
    [merchantEmail],
  )
  const state = stateResult.rows[0]
  if (!state || month !== (state.last_month ? nextMonth(state.last_month) : state.first_month))
    throw new Error("Invoices must be issued in consecutive billing-month order.")

  const events = await client.query(
    `SELECT id, source_type, amount::text, billing_month FROM merchant_fee_events
     WHERE merchant_email = $1 AND invoice_id IS NULL AND billing_month <= $2
     ORDER BY billing_month, occurred_at, id FOR UPDATE`,
    [merchantEmail, month],
  )
  let collections = 0n
  let refunds = 0n
  let adjustments = 0n
  for (const event of events.rows) {
    const amount = parseMinorUnits(event.amount)
    if (event.billing_month < month || event.source_type === "REFUND_REVERSAL") adjustments += event.source_type === "REFUND" ? -amount : amount
    else if (event.source_type === "REFUND") refunds += amount
    else collections += amount
  }
  const openingCarry = parseMinorUnits(state.carry_forward)
  const calculation = calculateMerchantInvoice({
    collections: formatMinorUnits(collections),
    refunds: formatMinorUnits(refunds),
    adjustments: formatMinorUnits(adjustments),
    carryForward: formatMinorUnits(openingCarry),
  })
  const id = randomUUID()
  const reference = `INV-${month}-${id}`
  const result = await client.query(
    `INSERT INTO merchant_fee_invoices
       (id, merchant_email, billing_month, reference, collections, refunds, adjustments,
        opening_carry, net_collections, closing_carry, amount_due, issued_at, due_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12::timestamptz + INTERVAL '14 days')
     RETURNING *`,
    [id, merchantEmail, month, reference, formatMinorUnits(collections),
      formatMinorUnits(refunds), formatMinorUnits(adjustments), formatMinorUnits(openingCarry),
      calculation.netCollections, calculation.carryForward, calculation.amountDue, issuedAt],
  )
  if (events.rows.length)
    await client.query(
      "UPDATE merchant_fee_events SET invoice_id = $1 WHERE id = ANY($2::uuid[])",
      [id, events.rows.map((event) => event.id)],
    )
  await client.query(
    "UPDATE merchant_fee_billing_state SET last_month = $2, carry_forward = $3 WHERE merchant_email = $1",
    [merchantEmail, month, calculation.carryForward],
  )
  await client.query(
    "INSERT INTO merchant_fee_invoice_email_outbox (invoice_id) VALUES ($1)",
    [id],
  )
  return { invoice: result.rows[0], created: true }
}

export async function payMerchantFeeInvoice(client, {
  merchantEmail,
  invoiceId,
  idempotencyKey,
  stepUpToken,
  jwtSecret,
  getMerchantWalletState,
}) {
  if (!merchantEmail || !invoiceId || !idempotencyKey || !stepUpToken ||
      !jwtSecret || typeof getMerchantWalletState !== "function") {
    throw new Error("Invoice payment authorization is incomplete.")
  }
  const account = await client.query(
    "SELECT active FROM merchant_accounts WHERE email = $1 FOR UPDATE",
    [merchantEmail],
  )
  if (!account.rowCount || !account.rows[0].active)
    throw new Error("The merchant account must be active to pay invoices.")
  const invoiceResult = await client.query(
    `SELECT id, merchant_email, reference, amount_due::text
     FROM merchant_fee_invoices WHERE id = $1 AND merchant_email = $2 FOR UPDATE`,
    [invoiceId, merchantEmail],
  )
  const invoice = invoiceResult.rows[0]
  if (!invoice) throw new Error("The merchant invoice was not found.")
  const stepUp = await verifyInvoiceStepUp(jwtSecret, stepUpToken, {
    merchantEmail, invoiceId, amount: invoice.amount_due, idempotencyKey,
  })
  const priorKey = await client.query(
    `SELECT invoice_id FROM merchant_fee_invoice_payments
     WHERE merchant_email = $1 AND idempotency_key = $2`,
    [merchantEmail, idempotencyKey],
  )
  if (priorKey.rowCount && priorKey.rows[0].invoice_id !== invoiceId)
    throw new Error("This idempotency key was already used for a different invoice.")
  const priorPayment = await client.query(
    `SELECT paid_at, amount::text, idempotency_key FROM merchant_fee_invoice_payments
     WHERE invoice_id = $1`,
    [invoiceId],
  )
  if (priorPayment.rowCount) {
    if (priorPayment.rows[0].idempotency_key !== idempotencyKey)
      throw new Error("This invoice has already been paid.")
    return { created: false, reference: invoice.reference, ...priorPayment.rows[0] }
  }
  const amount = parseMinorUnits(invoice.amount_due)
  if (amount <= 0n) throw new Error("This statement does not require payment.")
  const wallet = await getMerchantWalletState(client, merchantEmail)
  const available = parseMinorUnits(wallet.balance_exact) - parseMinorUnits(wallet.reserved_exact)
  if (available < amount) throw new Error("Insufficient available merchant wallet balance.")
  const consumed = await client.query(
    `INSERT INTO used_step_up_tokens (jti, merchant_email, expires_at)
     VALUES ($1, $2, to_timestamp($3))
     ON CONFLICT (jti) DO NOTHING RETURNING jti`,
    [stepUp.jti, merchantEmail, stepUp.expiresAt],
  )
  if (!consumed.rowCount) throw new Error("The security confirmation has already been used.")
  await client.query(
    `INSERT INTO merchant_wallet_ledger
       (id, merchant_email, source_type, source_id, amount, reference_no)
     VALUES ($1, $2, 'MERCHANT_INVOICE', $3, $4, $5)`,
    [randomUUID(), merchantEmail, invoiceId, formatMinorUnits(-amount), invoice.reference],
  )
  await client.query(
    `INSERT INTO platform_fee_ledger (id, source_type, source_id, merchant_email, amount)
     VALUES ($1, 'MERCHANT_INVOICE', $2, $3, $4)`,
    [randomUUID(), invoiceId, merchantEmail, formatMinorUnits(amount)],
  )
  await postBalancedJournal(client, {
    sourceType: "MERCHANT_INVOICE",
    sourceId: invoiceId,
    reference: invoice.reference,
    lines: [
      { accountCode: "MERCHANT_PAYABLE", side: "debit", amount: formatMinorUnits(amount) },
      { accountCode: "PLATFORM_FEE_REVENUE", side: "credit", amount: formatMinorUnits(amount) },
    ],
  })
  const payment = await client.query(
    `INSERT INTO merchant_fee_invoice_payments
       (invoice_id, merchant_email, idempotency_key, amount)
     VALUES ($1, $2, $3, $4) RETURNING paid_at, amount::text`,
    [invoiceId, merchantEmail, idempotencyKey, formatMinorUnits(amount)],
  )
  return { created: true, reference: invoice.reference, ...payment.rows[0] }
}
