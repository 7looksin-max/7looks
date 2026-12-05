BEGIN;
-- R04 catalogue
CREATE TABLE products(
  organization_id uuid NOT NULL REFERENCES organizations(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name))>0), description text,
  type text NOT NULL CHECK (type IN ('physical','digital','service')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (organization_id,id));
CREATE TABLE variants(
  organization_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), product_id uuid NOT NULL,
  sku text NOT NULL CHECK (length(trim(sku))>0), name text NOT NULL,
  price numeric(19,4) NOT NULL CHECK (price>=0), currency char(3) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id,id), FOREIGN KEY (organization_id,product_id) REFERENCES products(organization_id,id));
CREATE UNIQUE INDEX variants_sku ON variants(organization_id, lower(sku));
CREATE TABLE barcodes(
  organization_id uuid NOT NULL, code text NOT NULL CHECK (code ~ '^[\x21-\x7E]{1,64}$'), variant_id uuid NOT NULL,
  PRIMARY KEY (organization_id,code), FOREIGN KEY (organization_id,variant_id) REFERENCES variants(organization_id,id));

-- R05 immutable movement ledger + projection + reservations
CREATE TABLE stock_movements(
  organization_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), location_id uuid NOT NULL, variant_id uuid NOT NULL,
  quantity numeric(19,4) NOT NULL CHECK (quantity<>0),
  kind text NOT NULL CHECK (kind IN ('opening','adjustment','receipt','sale','return','transfer_in','transfer_out','write_off')),
  reason text, idempotency_key text, created_by uuid NOT NULL, correlation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id,id), UNIQUE (organization_id,idempotency_key),
  FOREIGN KEY (organization_id,location_id) REFERENCES locations(organization_id,id),
  FOREIGN KEY (organization_id,variant_id) REFERENCES variants(organization_id,id),
  FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,id),
  CHECK (kind<>'opening' OR quantity>0),
  CHECK (kind NOT IN ('adjustment','write_off') OR length(trim(coalesce(reason,'')))>0));
CREATE UNIQUE INDEX stock_opening_once ON stock_movements(organization_id,location_id,variant_id) WHERE kind='opening';
CREATE FUNCTION movement_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'stock_movements is append-only'; END $$;
CREATE TRIGGER movements_no_change BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION movement_immutable();

CREATE TABLE stock_balances(
  organization_id uuid NOT NULL, location_id uuid NOT NULL, variant_id uuid NOT NULL,
  on_hand numeric(19,4) NOT NULL DEFAULT 0 CHECK (on_hand>=0),
  reserved numeric(19,4) NOT NULL DEFAULT 0 CHECK (reserved>=0),
  PRIMARY KEY (organization_id,location_id,variant_id), CHECK (reserved<=on_hand),
  FOREIGN KEY (organization_id,location_id) REFERENCES locations(organization_id,id),
  FOREIGN KEY (organization_id,variant_id) REFERENCES variants(organization_id,id));
CREATE FUNCTION apply_movement() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  INSERT INTO stock_balances(organization_id,location_id,variant_id,on_hand) VALUES (NEW.organization_id,NEW.location_id,NEW.variant_id,NEW.quantity)
  ON CONFLICT (organization_id,location_id,variant_id) DO UPDATE SET on_hand = stock_balances.on_hand + EXCLUDED.on_hand;
  RETURN NEW; END $$;
CREATE TRIGGER movements_apply AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION apply_movement();

CREATE TABLE stock_reservations(
  organization_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), location_id uuid NOT NULL, variant_id uuid NOT NULL,
  quantity numeric(19,4) NOT NULL CHECK (quantity>0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','released','consumed')),
  reference text, idempotency_key text, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id,id), UNIQUE (organization_id,idempotency_key),
  FOREIGN KEY (organization_id,location_id) REFERENCES locations(organization_id,id),
  FOREIGN KEY (organization_id,variant_id) REFERENCES variants(organization_id,id),
  FOREIGN KEY (organization_id,created_by) REFERENCES memberships(organization_id,id));

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['products','variants','barcodes','stock_movements','stock_balances','stock_reservations'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY; ALTER TABLE %I FORCE ROW LEVEL SECURITY', t, t);
  EXECUTE format('CREATE POLICY tenant ON %I USING (organization_id=current_org()) WITH CHECK (organization_id=current_org())', t);
 END LOOP; END $$;
-- No DELETE on products/variants (referenced products are archived, never deleted). Ledger: insert + read only.
GRANT SELECT,INSERT,UPDATE ON products, variants, stock_balances, stock_reservations TO app_user;
GRANT SELECT,INSERT,DELETE ON barcodes TO app_user;
GRANT SELECT,INSERT ON stock_movements TO app_user;
COMMIT;
