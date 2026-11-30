-- ADR-A1 (price) and ADR-A2 (24-hour clock). Additive: old code keeps working.
ALTER TABLE orders ADD COLUMN price_amount_inr INTEGER CHECK (price_amount_inr IS NULL OR price_amount_inr >= 0);
ALTER TABLE orders ADD COLUMN clock_started_at TEXT;
ALTER TABLE orders ADD COLUMN clock_kind TEXT CHECK (clock_kind IS NULL OR clock_kind IN ('first_delivery','change'));
CREATE INDEX idx_orders_clock ON orders(clock_started_at);
-- Rule "clock_kind is null exactly when clock_started_at is null" is enforced in code
-- (a CHECK cannot be added to an existing table by ALTER in SQLite).
