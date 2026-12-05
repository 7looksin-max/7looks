BEGIN;
-- Fix: INSERT ... ON CONFLICT checks CHECK(on_hand>=0) on the proposed row first, so every decrease failed.
-- Update first; insert only when no balance row exists (a first-ever negative movement still fails the CHECK, as it should).
CREATE OR REPLACE FUNCTION apply_movement() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  LOOP
    UPDATE stock_balances SET on_hand = on_hand + NEW.quantity
      WHERE organization_id = NEW.organization_id AND location_id = NEW.location_id AND variant_id = NEW.variant_id;
    IF FOUND THEN RETURN NEW; END IF;
    BEGIN
      INSERT INTO stock_balances(organization_id,location_id,variant_id,on_hand)
        VALUES (NEW.organization_id, NEW.location_id, NEW.variant_id, NEW.quantity);
      RETURN NEW;
    EXCEPTION WHEN unique_violation THEN
      NULL; -- another transaction created the row first: loop and UPDATE it
    END;
  END LOOP;
END $$;
COMMIT;
