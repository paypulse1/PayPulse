export const merchantFeeCutoverSchema = `
  CREATE TABLE IF NOT EXISTS merchant_fee_cutover (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    starts_at TIMESTAMPTZ NOT NULL,
    scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    scheduled_by TEXT NOT NULL CHECK (LENGTH(BTRIM(scheduled_by)) > 0),
    CHECK (starts_at > scheduled_at),
    CHECK (starts_at = DATE_TRUNC('month', starts_at AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila')
  );
  CREATE OR REPLACE FUNCTION prevent_merchant_fee_cutover_change()
  RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    RAISE EXCEPTION 'Merchant fee cutover is immutable';
  END;
  $$;
  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgrelid = 'merchant_fee_cutover'::regclass
        AND tgname = 'merchant_fee_cutover_immutable'
        AND NOT tgisinternal
    ) THEN
      CREATE TRIGGER merchant_fee_cutover_immutable
        BEFORE UPDATE OR DELETE ON merchant_fee_cutover
        FOR EACH ROW EXECUTE FUNCTION prevent_merchant_fee_cutover_change();
    END IF;
  END;
  $$;
  CREATE OR REPLACE FUNCTION enroll_merchant_fee_on_status_change()
  RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE
    cutover_start TIMESTAMPTZ;
    enrollment_start TIMESTAMPTZ;
  BEGIN
    SELECT starts_at INTO cutover_start FROM merchant_fee_cutover WHERE singleton;
    IF cutover_start IS NULL OR NOW() < cutover_start THEN
      RETURN NEW;
    END IF;
    IF OLD.active THEN
      enrollment_start := GREATEST(cutover_start, OLD.created_at);
    ELSIF NEW.active THEN
      enrollment_start := NOW();
    ELSE
      RETURN NEW;
    END IF;
    INSERT INTO merchant_fee_billing_state (merchant_email, first_month)
    VALUES (NEW.email, TO_CHAR(enrollment_start AT TIME ZONE 'Asia/Manila', 'YYYY-MM'))
    ON CONFLICT (merchant_email) DO NOTHING;
    RETURN NEW;
  END;
  $$;
  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgrelid = 'merchant_accounts'::regclass
        AND tgname = 'merchant_fee_enrollment_on_status_change'
        AND NOT tgisinternal
    ) THEN
      CREATE TRIGGER merchant_fee_enrollment_on_status_change
        AFTER UPDATE OF active ON merchant_accounts
        FOR EACH ROW WHEN (OLD.active IS DISTINCT FROM NEW.active)
        EXECUTE FUNCTION enroll_merchant_fee_on_status_change();
    END IF;
  END;
  $$;
`

export async function scheduleMerchantFeeCutover(client, scheduledBy) {
  if (typeof scheduledBy !== "string" || !scheduledBy.trim())
    throw new Error("The cutover scheduler identity is required.")
  const result = await client.query(
    `INSERT INTO merchant_fee_cutover (starts_at, scheduled_by)
     VALUES (
       (DATE_TRUNC('month', NOW() AT TIME ZONE 'Asia/Manila') + INTERVAL '1 month')
         AT TIME ZONE 'Asia/Manila',
       $1
     )
     ON CONFLICT (singleton) DO NOTHING
     RETURNING starts_at, scheduled_at, scheduled_by`,
    [scheduledBy.trim()],
  )
  if (result.rowCount) return { ...result.rows[0], created: true }
  const existing = await client.query(
    "SELECT starts_at, scheduled_at, scheduled_by FROM merchant_fee_cutover WHERE singleton = TRUE",
  )
  if (!existing.rowCount) throw new Error("The existing fee cutover could not be read.")
  return { ...existing.rows[0], created: false }
}
