-- Branches step 8 (BRANCHES-DESIGN §3): a receipt or invoice prefix is fixed once its counter has moved, so no printed
-- number is ever re-labelled. The clinic admin edits a branch in step 8; this is the guard that edit cannot pass.
CREATE FUNCTION enforce_branch_prefix_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.receipt_prefix IS DISTINCT FROM OLD.receipt_prefix AND OLD.next_receipt_number > 1 THEN
    RAISE EXCEPTION 'branch % has issued receipts: its receipt prefix is fixed', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'branches_prefix_fixed_once_used';
  END IF;
  IF NEW.invoice_prefix IS DISTINCT FROM OLD.invoice_prefix AND OLD.next_invoice_number > 1 THEN
    RAISE EXCEPTION 'branch % has issued invoices: its invoice prefix is fixed', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'branches_prefix_fixed_once_used';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER branches_prefix_fixed_once_used BEFORE UPDATE OF receipt_prefix, invoice_prefix ON branches
  FOR EACH ROW EXECUTE FUNCTION enforce_branch_prefix_fixed();
