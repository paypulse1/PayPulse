export const merchantInvoiceRolloutGuardSchema = `
  CREATE OR REPLACE FUNCTION check_merchant_collection_cutover()
  RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.merchant_email IS NULL OR NEW.status NOT IN ('EXECUTED', 'MANUALLY_PAID')
       OR OLD.status IN ('EXECUTED', 'MANUALLY_PAID')
       OR NOT EXISTS (SELECT 1 FROM merchant_fee_cutover
         WHERE singleton AND starts_at <= clock_timestamp()) THEN
      RETURN NEW;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM merchant_fee_collection_classifications classification
      WHERE classification.payment_id = NEW.id AND classification.merchant_email = NEW.merchant_email
        AND (classification.fee_model = 'LEGACY' OR EXISTS (
          SELECT 1 FROM merchant_fee_events event
          WHERE event.source_type = 'COLLECTION' AND event.source_id = NEW.id
            AND event.merchant_email = NEW.merchant_email
        ))
    ) THEN
      RAISE EXCEPTION 'Collection settlement requires a merchant fee classification and event';
    END IF;
    RETURN NEW;
  END;
  $$;
  CREATE OR REPLACE FUNCTION check_merchant_refund_cutover()
  RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.refund_payment_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM merchant_fee_collection_classifications
      WHERE payment_id = NEW.refund_payment_id AND merchant_email = NEW.merchant_email
        AND fee_model = 'INVOICE'
    ) THEN
      RETURN NEW;
    END IF;
    IF UPPER(NEW.status) IN ('EXECUTED', 'SUCCESS', 'COMPLETED')
       AND NOT EXISTS (SELECT 1 FROM merchant_fee_events
         WHERE source_type = 'REFUND' AND source_id = NEW.id
           AND merchant_email = NEW.merchant_email AND collection_source_id = NEW.refund_payment_id) THEN
      RAISE EXCEPTION 'Invoice-mode refund settlement requires a merchant fee event';
    END IF;
    IF UPPER(NEW.status) = 'REVERSED'
       AND EXISTS (SELECT 1 FROM merchant_fee_events
         WHERE source_type = 'REFUND' AND source_id = NEW.id)
       AND NOT EXISTS (SELECT 1 FROM merchant_fee_events
         WHERE source_type = 'REFUND_REVERSAL' AND source_id = NEW.id
           AND merchant_email = NEW.merchant_email AND collection_source_id = NEW.refund_payment_id
           AND refund_source_id = NEW.id) THEN
      RAISE EXCEPTION 'Invoice-mode refund reversal requires a merchant fee event';
    END IF;
    RETURN NEW;
  END;
  $$;
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'payment_links'::regclass
      AND tgname = 'merchant_collection_cutover_guard' AND NOT tgisinternal) THEN
      CREATE CONSTRAINT TRIGGER merchant_collection_cutover_guard
        AFTER UPDATE ON payment_links DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION check_merchant_collection_cutover();
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'disbursements'::regclass
      AND tgname = 'merchant_refund_cutover_guard' AND NOT tgisinternal) THEN
      CREATE CONSTRAINT TRIGGER merchant_refund_cutover_guard
        AFTER UPDATE ON disbursements DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION check_merchant_refund_cutover();
    END IF;
  END;
  $$;
`
