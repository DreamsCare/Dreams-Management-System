CREATE TABLE IF NOT EXISTS locations (
  id TEXT PRIMARY KEY,
  code VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  personal_email VARCHAR(255),
  password_hash TEXT NOT NULL,
  role VARCHAR(100) NOT NULL,
  location_id TEXT REFERENCES locations(id),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  code VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  size VARCHAR(50),
  retail_price NUMERIC(12,2) NOT NULL CHECK (retail_price >= 0),
  wholesale_price NUMERIC(12,2) NOT NULL CHECK (wholesale_price >= 0),
  reorder_level INTEGER NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cartons (
  id TEXT PRIMARY KEY,
  code VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS carton_items (
  carton_id TEXT NOT NULL REFERENCES cartons(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (carton_id, product_id)
);

CREATE TABLE IF NOT EXISTS inventory (
  location_id TEXT NOT NULL REFERENCES locations(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  carton_quantity INTEGER NOT NULL DEFAULT 0 CHECK (carton_quantity >= 0),
  loose_pack_quantity INTEGER NOT NULL DEFAULT 0 CHECK (loose_pack_quantity >= 0),
  reserved_cartons INTEGER NOT NULL DEFAULT 0 CHECK (reserved_cartons >= 0),
  reserved_packs INTEGER NOT NULL DEFAULT 0 CHECK (reserved_packs >= 0),
  reorder_level INTEGER NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  PRIMARY KEY (location_id, product_id),
  CHECK (reserved_quantity <= quantity)
);

ALTER TABLE inventory ADD COLUMN IF NOT EXISTS carton_quantity INTEGER NOT NULL DEFAULT 0;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS loose_pack_quantity INTEGER NOT NULL DEFAULT 0;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS reserved_cartons INTEGER NOT NULL DEFAULT 0;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS reserved_packs INTEGER NOT NULL DEFAULT 0;
UPDATE inventory
SET loose_pack_quantity = quantity, reserved_packs = reserved_quantity
WHERE quantity > 0 AND carton_quantity = 0 AND loose_pack_quantity = 0;

CREATE TABLE IF NOT EXISTS inventory_movements (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL REFERENCES locations(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  movement_type VARCHAR(30) NOT NULL,
  quantity_change INTEGER NOT NULL,
  reference TEXT,
  created_by TEXT REFERENCES users(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(30),
  email VARCHAR(255),
  address TEXT,
  shop_name VARCHAR(150),
  contact_person_name VARCHAR(150),
  credit_limit NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE customers ADD COLUMN IF NOT EXISTS shop_name VARCHAR(150);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS contact_person_name VARCHAR(150);

CREATE TABLE IF NOT EXISTS payment_methods (
  id TEXT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS cashier_sessions (
  id TEXT PRIMARY KEY,
  cashier_id TEXT NOT NULL REFERENCES users(id),
  location_id TEXT NOT NULL REFERENCES locations(id),
  opening_cash NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
  opened_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  closed_by TEXT REFERENCES users(id),
  status VARCHAR(20) NOT NULL DEFAULT 'Open',
  actual_closing_cash NUMERIC(12,2),
  cash_variance NUMERIC(12,2),
  approval_status VARCHAR(20)
);

CREATE TABLE IF NOT EXISTS cash_movements (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES cashier_sessions(id),
  movement_type VARCHAR(10) NOT NULL CHECK (movement_type IN ('in', 'out')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending',
  created_by TEXT REFERENCES users(id),
  approved_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  receipt_number VARCHAR(50) NOT NULL UNIQUE,
  location_id TEXT NOT NULL REFERENCES locations(id),
  customer_id TEXT REFERENCES customers(id),
  cashier_id TEXT NOT NULL REFERENCES users(id),
  cashier_session_id TEXT REFERENCES cashier_sessions(id),
  sale_type VARCHAR(20) NOT NULL CHECK (sale_type IN ('RETAIL', 'WHOLESALE')),
  discount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  subtotal NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
  total NUMERIC(12,2) NOT NULL CHECK (total >= 0),
  amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  balance_due NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (balance_due >= 0),
  payment_status VARCHAR(30) NOT NULL,
  status VARCHAR(30) NOT NULL,
  legacy_quantity INTEGER,
  legacy_import_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE sales ADD COLUMN IF NOT EXISTS legacy_quantity INTEGER;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS legacy_import_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_legacy_import_key
  ON sales(legacy_import_key) WHERE legacy_import_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS sale_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id),
  carton_id TEXT REFERENCES cartons(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  CHECK ((product_id IS NULL) <> (carton_id IS NULL))
);

CREATE TABLE IF NOT EXISTS sale_payments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  payment_method_id TEXT REFERENCES payment_methods(id),
  method_name VARCHAR(100) NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reference_code VARCHAR(150),
  verification_status VARCHAR(30) NOT NULL DEFAULT 'manually_recorded',
  recorded_by TEXT REFERENCES users(id),
  cashier_session_id TEXT REFERENCES cashier_sessions(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS reference_code VARCHAR(150);

CREATE TABLE IF NOT EXISTS stock_transfers (
  id TEXT PRIMARY KEY,
  reference VARCHAR(50) NOT NULL UNIQUE,
  from_location_id TEXT NOT NULL REFERENCES locations(id),
  to_location_id TEXT NOT NULL REFERENCES locations(id),
  status VARCHAR(30) NOT NULL,
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  received_at TIMESTAMPTZ,
  CHECK (from_location_id <> to_location_id)
);

CREATE TABLE IF NOT EXISTS stock_transfer_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_id TEXT NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number VARCHAR(50) NOT NULL UNIQUE,
  customer_id TEXT REFERENCES customers(id),
  location_id TEXT NOT NULL REFERENCES locations(id),
  assigned_employee_id TEXT REFERENCES users(id),
  source VARCHAR(100),
  sale_type VARCHAR(20) NOT NULL CHECK (sale_type IN ('RETAIL', 'WHOLESALE')),
  subtotal NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
  discount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  delivery_charge NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (delivery_charge >= 0),
  total NUMERIC(12,2) NOT NULL CHECK (total >= 0),
  amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  payment_status VARCHAR(30) NOT NULL,
  status VARCHAR(30) NOT NULL,
  reserve_stock BOOLEAN NOT NULL DEFAULT FALSE,
  reservation_status VARCHAR(30) NOT NULL DEFAULT 'None',
  reservation_expires_at TIMESTAMPTZ,
  delivery_details TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id),
  carton_id TEXT REFERENCES cartons(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  CHECK ((product_id IS NULL) <> (carton_id IS NULL))
);

CREATE TABLE IF NOT EXISTS order_payments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  payment_method_id TEXT REFERENCES payment_methods(id),
  method_name VARCHAR(100) NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reference_code VARCHAR(150),
  verification_status VARCHAR(30) NOT NULL,
  recorded_by TEXT REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE order_payments ADD COLUMN IF NOT EXISTS reference_code VARCHAR(150);

CREATE TABLE IF NOT EXISTS order_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  action VARCHAR(150) NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  employee_id TEXT REFERENCES users(id),
  employee_name VARCHAR(150),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  reference VARCHAR(50) NOT NULL UNIQUE,
  category VARCHAR(100),
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  description TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'Pending',
  expense_date TIMESTAMPTZ NOT NULL,
  created_by TEXT REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  assigned_to TEXT REFERENCES users(id),
  priority VARCHAR(30),
  deadline TIMESTAMPTZ,
  status VARCHAR(30) NOT NULL,
  email_status VARCHAR(30),
  email_recipient VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  start_at TIMESTAMPTZ NOT NULL,
  location TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  published_name VARCHAR(150),
  published_by TEXT REFERENCES users(id),
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS announcement_replies (
  id TEXT PRIMARY KEY,
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  parent_reply_id TEXT REFERENCES announcement_replies(id),
  author_id TEXT REFERENCES users(id),
  author_name VARCHAR(150),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(150),
  size_bytes BIGINT,
  file_path TEXT,
  uploaded_by TEXT REFERENCES users(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id TEXT PRIMARY KEY,
  reference VARCHAR(50) NOT NULL UNIQUE,
  location_id TEXT NOT NULL REFERENCES locations(id),
  reason TEXT,
  status VARCHAR(30) NOT NULL,
  created_by TEXT REFERENCES users(id),
  approved_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_adjustment_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  adjustment_id TEXT NOT NULL REFERENCES stock_adjustments(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  new_quantity INTEGER NOT NULL CHECK (new_quantity >= 0),
  notes TEXT
);

CREATE TABLE IF NOT EXISTS stocktakes (
  id TEXT PRIMARY KEY,
  reference VARCHAR(50) NOT NULL UNIQUE,
  location_id TEXT NOT NULL REFERENCES locations(id),
  status VARCHAR(30) NOT NULL,
  counted_at TIMESTAMPTZ,
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stocktake_items (
  id TEXT PRIMARY KEY,
  stocktake_id TEXT NOT NULL REFERENCES stocktakes(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  recorded_quantity INTEGER NOT NULL CHECK (recorded_quantity >= 0),
  counted_quantity INTEGER NOT NULL CHECK (counted_quantity >= 0),
  variance INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS returns (
  id TEXT PRIMARY KEY,
  return_number VARCHAR(50) NOT NULL UNIQUE,
  sale_id TEXT REFERENCES sales(id),
  customer_id TEXT REFERENCES customers(id),
  status VARCHAR(30) NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refunds (
  id TEXT PRIMARY KEY,
  return_id TEXT REFERENCES returns(id),
  cashier_session_id TEXT REFERENCES cashier_sessions(id),
  method VARCHAR(100),
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  status VARCHAR(30) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL REFERENCES users(id),
  work_date DATE NOT NULL,
  check_in TIMESTAMPTZ,
  check_out TIMESTAMPTZ,
  status VARCHAR(30) NOT NULL,
  UNIQUE (employee_id, work_date)
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL REFERENCES users(id),
  leave_type VARCHAR(50),
  start_date DATE,
  end_date DATE,
  reason TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'Pending',
  approved_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS price_history (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  retail_price NUMERIC(12,2) NOT NULL,
  wholesale_price NUMERIC(12,2) NOT NULL,
  changed_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customer_pricing (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  effective_from DATE,
  effective_to DATE,
  UNIQUE (customer_id, product_id)
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  description TEXT,
  status VARCHAR(30),
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_assignments (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES users(id),
  assigned_by TEXT REFERENCES users(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, employee_id)
);

CREATE TABLE IF NOT EXISTS permissions (
  code VARCHAR(100) PRIMARY KEY,
  description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id TEXT PRIMARY KEY,
  role VARCHAR(100) NOT NULL,
  permission VARCHAR(100) NOT NULL REFERENCES permissions(code),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (role, permission)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  title VARCHAR(200) NOT NULL,
  body TEXT,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  type VARCHAR(100) NOT NULL,
  reference TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  location_id TEXT REFERENCES locations(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS application_settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_inventory_product ON inventory(product_id);
CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_sales_location ON sales(location_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned ON tasks(assigned_to);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_log(user_id);
