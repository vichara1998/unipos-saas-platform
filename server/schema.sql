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

CREATE TABLE IF NOT EXISTS business_categories (
 category_key text PRIMARY KEY,
 name text NOT NULL,
 description text NOT NULL,
 enabled boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS module_definitions (
 module_key text PRIMARY KEY,
 version text NOT NULL DEFAULT '1.0.0',
 name text NOT NULL,
 description text NOT NULL,
 access_type text NOT NULL CHECK(access_type IN ('core','paid')),
 published boolean NOT NULL DEFAULT false,
 config_schema jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS module_category_recommendations (
 module_key text NOT NULL REFERENCES module_definitions(module_key),
 category_key text NOT NULL REFERENCES business_categories(category_key),
 PRIMARY KEY(module_key,category_key)
);
CREATE TABLE IF NOT EXISTS module_dependencies (
 module_key text NOT NULL REFERENCES module_definitions(module_key),
 requires_module_key text NOT NULL REFERENCES module_definitions(module_key),
 PRIMARY KEY(module_key,requires_module_key),
 CHECK(module_key<>requires_module_key)
);
CREATE TABLE IF NOT EXISTS business_category_assignments (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 category_key text NOT NULL REFERENCES business_categories(category_key),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,category_key)
);
CREATE INDEX IF NOT EXISTS business_category_assignments_category ON business_category_assignments(category_key,user_id);
CREATE TABLE IF NOT EXISTS business_modules (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 module_key text NOT NULL REFERENCES module_definitions(module_key),
 enabled boolean NOT NULL DEFAULT true,
 settings jsonb NOT NULL DEFAULT '{}'::jsonb,
 source text NOT NULL DEFAULT 'legacy' CHECK(source IN ('legacy','license','admin','plan','trial')),
 activated_at timestamptz NOT NULL DEFAULT now(),
 deactivated_at timestamptz,
 PRIMARY KEY(user_id,module_key)
);
CREATE INDEX IF NOT EXISTS business_modules_enabled ON business_modules(user_id,module_key) WHERE enabled=true;
CREATE TABLE IF NOT EXISTS feature_requests (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 category_key text NOT NULL REFERENCES business_categories(category_key),
 module_key text REFERENCES module_definitions(module_key),
 title text NOT NULL,
 description text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewing','approved','rejected')),
 admin_note text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES admin_users(id),
 reviewed_at timestamptz
);
CREATE INDEX IF NOT EXISTS feature_requests_tenant ON feature_requests(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS feature_requests_admin ON feature_requests(status,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS feature_requests_open_module ON feature_requests(user_id,module_key)
 WHERE module_key IS NOT NULL AND status IN ('pending','reviewing');

INSERT INTO business_categories(category_key,name,description) VALUES
 ('grocery','Grocery and supermarket','Grocery, convenience, and supermarket businesses.'),
 ('retail','General retail','Small shops and general retail businesses.'),
 ('salon','Salon and beauty','Salons, barbers, and beauty centers.'),
 ('restaurant','Restaurant and cafe','Restaurants, cafes, and food service businesses.'),
 ('hotel','Hotel and guesthouse','Hotels, guesthouses, and accommodation.'),
 ('travel','Travel and tours','Travel agencies and tour operators.'),
 ('pharmacy','Pharmacy','Pharmacies and medicine retailers.'),
 ('wholesale','Hardware and wholesale','Hardware, wholesale, and bulk-sales businesses.'),
 ('apparel','Clothing and electronics','Clothing, electronics, and specialty retail.'),
 ('repair','Repair and services','Repair shops and service centers.'),
 ('fitness','Gym and fitness','Gyms, studios, and fitness centers.'),
 ('other','Other business','Other business types.')
ON CONFLICT(category_key) DO NOTHING;

INSERT INTO module_definitions(module_key,version,name,description,access_type,published) VALUES
 ('retail','1.0.0','General retail POS','Existing products, promotions, checkout, orders, and receipts.','core',true),
 ('restaurant','1.0.0','Restaurant','Restaurant and kitchen workflows are not yet delivered.','paid',false),
 ('salon','1.0.0','Salon and services','Appointments and salon service workflows are not yet delivered.','paid',false),
 ('multi_location','1.0.0','Multiple locations','Branch management is not yet delivered.','paid',false),
 ('extra_users','1.0.0','Additional users','Employee accounts and invitations are not yet delivered.','paid',false),
 ('grocery_tools','1.0.0','Grocery operations','Barcode and scale workflows, expiry tracking, supplier purchasing, and bulk pricing are not yet delivered.','paid',false),
 ('hotel','1.0.0','Hotel operations','Room availability, reservations, guest stays, check-in/out, and housekeeping are not yet delivered.','paid',false),
 ('travel','1.0.0','Travel operations','Tour packages, itineraries, booking documents, deposits, and installments are not yet delivered.','paid',false),
 ('pharmacy','1.0.0','Pharmacy controls','Medicine batches, expiry alerts, prescription workflows, and recalls are not yet delivered.','paid',false),
 ('repair','1.0.0','Repair services','Service jobs, estimates, repair status, and service history are not yet delivered.','paid',false),
 ('fitness','1.0.0','Fitness memberships','Memberships, attendance, class schedules, and renewals are not yet delivered.','paid',false)
ON CONFLICT(module_key) DO NOTHING;

INSERT INTO module_category_recommendations(module_key,category_key) VALUES
 ('retail','grocery'),
 ('retail','retail'),
 ('retail','pharmacy'),
 ('retail','wholesale'),
 ('retail','apparel'),
 ('restaurant','restaurant'),
 ('salon','salon'),
 ('grocery_tools','grocery'),
 ('hotel','hotel'),
 ('travel','travel'),
 ('pharmacy','pharmacy'),
 ('repair','repair'),
 ('fitness','fitness')
ON CONFLICT(module_key,category_key) DO NOTHING;

DELETE FROM module_category_recommendations
WHERE module_key='multi_location' AND category_key IN ('hotel','travel');

INSERT INTO business_category_assignments(user_id,category_key)
SELECT id,'retail' FROM users
ON CONFLICT(user_id,category_key) DO NOTHING;

INSERT INTO business_modules(user_id,module_key,enabled,source)
SELECT u.id,legacy.module_key,true,'legacy'
FROM users u
CROSS JOIN LATERAL unnest(u.module_keys) AS legacy(module_key)
JOIN module_definitions d ON d.module_key=legacy.module_key
ON CONFLICT(user_id,module_key) DO NOTHING;
