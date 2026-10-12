CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL, password_hash text,
 business_name text NOT NULL, currency text NOT NULL CHECK(currency IN ('LKR','USD')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','active','rejected','revoked')),
 module_keys text[] NOT NULL DEFAULT ARRAY['retail'], license_expiry timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS admin_users (id uuid PRIMARY KEY, email text UNIQUE NOT NULL, password_hash text NOT NULL, role text NOT NULL DEFAULT 'superadmin', last_login timestamptz);
CREATE TABLE IF NOT EXISTS sessions (id uuid PRIMARY KEY, subject_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('business','admin')), expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS tokens (hash text PRIMARY KEY, user_id uuid REFERENCES users(id), purpose text NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS products (id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) NOT NULL, name text NOT NULL, category text NOT NULL, price integer NOT NULL CHECK(price>=0), stock integer CHECK(stock>=0), enabled boolean NOT NULL DEFAULT true, image text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS products_tenant ON products(user_id);
CREATE TABLE IF NOT EXISTS promotions (id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) NOT NULL, name text NOT NULL, type text NOT NULL CHECK(type IN ('percent','fixed')), value integer NOT NULL CHECK(value>=0), active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS orders (id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) NOT NULL, client_id uuid NOT NULL, items_json jsonb NOT NULL, subtotal integer NOT NULL, discount_amount integer NOT NULL, total integer NOT NULL, payment_method text NOT NULL CHECK(payment_method IN ('cash','card')), cash_received integer, promo_id uuid, status text NOT NULL DEFAULT 'paid' CHECK(status IN ('pending','paid','failed')), stripe_payment_id text UNIQUE, checkout_session_id text UNIQUE, timestamp timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,client_id));
CREATE INDEX IF NOT EXISTS orders_tenant ON orders(user_id,timestamp);
CREATE TABLE IF NOT EXISTS license_payments (id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) NOT NULL, stripe_payment_id text UNIQUE NOT NULL, amount integer NOT NULL, module text NOT NULL, paid_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS module_licenses (user_id uuid REFERENCES users(id), module text NOT NULL, expires_at timestamptz NOT NULL, PRIMARY KEY(user_id,module));
CREATE TABLE IF NOT EXISTS webhook_events (id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS mail_outbox (id uuid PRIMARY KEY, recipient text NOT NULL, subject text NOT NULL, html text NOT NULL, sent_at timestamptz, attempts integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS reminder_log (user_id uuid REFERENCES users(id), expiry text NOT NULL, days integer NOT NULL, PRIMARY KEY(user_id,expiry,days));
CREATE TABLE IF NOT EXISTS audit_log (id uuid PRIMARY KEY, actor_id uuid NOT NULL, action text NOT NULL, target_id uuid, created_at timestamptz NOT NULL DEFAULT now());

ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout_session_id text UNIQUE;
