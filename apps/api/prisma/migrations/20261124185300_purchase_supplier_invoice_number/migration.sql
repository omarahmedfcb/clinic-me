-- INVENTORY-DESIGN §10 (ruled on the #320 preview): every purchase invoice carries the supplier's own invoice number. Rows saved
-- before it existed are marked UNRECORDED rather than given a number nobody wrote; no default afterwards, so every writer names one.
ALTER TABLE purchase_invoices ADD COLUMN supplier_invoice_number TEXT;
SELECT set_config('app.current_actor_id', system_actor_id()::text, false);
UPDATE purchase_invoices SET supplier_invoice_number = 'UNRECORDED';
SELECT set_config('app.current_actor_id', '', false);
ALTER TABLE purchase_invoices ALTER COLUMN supplier_invoice_number SET NOT NULL;
ALTER TABLE purchase_invoices ADD CONSTRAINT purchase_invoices_supplier_invoice_number
  CHECK (btrim(supplier_invoice_number) <> '' AND char_length(supplier_invoice_number) <= 60);
