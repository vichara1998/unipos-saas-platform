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
CREATE TABLE IF NOT EXISTS product_categories (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,name)
);
WITH canonical AS (
 SELECT user_id,lower(category) AS normalized,min(category) AS name
 FROM products
 GROUP BY user_id,lower(category)
)
UPDATE products p
SET category=canonical.name
FROM canonical
WHERE p.user_id=canonical.user_id
  AND lower(p.category)=canonical.normalized
  AND p.category<>canonical.name;
INSERT INTO product_categories(user_id,name)
SELECT DISTINCT user_id,category FROM products
ON CONFLICT(user_id,name) DO NOTHING;
CREATE UNIQUE INDEX IF NOT EXISTS product_categories_name_ci
 ON product_categories(user_id,lower(name));
DO $$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conname='products_category_fk' AND conrelid='products'::regclass
 ) THEN
  ALTER TABLE products
   ADD CONSTRAINT products_category_fk
   FOREIGN KEY(user_id,category)
   REFERENCES product_categories(user_id,name)
   ON UPDATE CASCADE ON DELETE RESTRICT;
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS promotions (id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) NOT NULL, name text NOT NULL, type text NOT NULL CHECK(type IN ('percent','fixed')), value integer NOT NULL CHECK(value>=0), active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS orders (id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) NOT NULL, client_id uuid NOT NULL, items_json jsonb NOT NULL, subtotal integer NOT NULL, discount_amount integer NOT NULL, total integer NOT NULL, payment_method text NOT NULL CHECK(payment_method IN ('cash','card')), cash_received integer, promo_id uuid, status text NOT NULL DEFAULT 'paid' CHECK(status IN ('pending','paid','failed')), stripe_payment_id text UNIQUE, checkout_session_id text UNIQUE, timestamp timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,client_id));
CREATE INDEX IF NOT EXISTS orders_tenant ON orders(user_id,timestamp);
CREATE TABLE IF NOT EXISTS license_payments (id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) NOT NULL, stripe_payment_id text UNIQUE NOT NULL, amount integer NOT NULL, module text NOT NULL, paid_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS billing_checkout_sessions (
 session_id text PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 module text NOT NULL,
 currency text NOT NULL CHECK(currency IN ('LKR','USD')),
 price_id text NOT NULL,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','paid','expired')),
 payment_intent text UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS billing_checkout_open_business_module
 ON billing_checkout_sessions(user_id,module) WHERE status='open';
CREATE TABLE IF NOT EXISTS module_licenses (user_id uuid REFERENCES users(id), module text NOT NULL, expires_at timestamptz NOT NULL, PRIMARY KEY(user_id,module));
CREATE TABLE IF NOT EXISTS webhook_events (id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS mail_outbox (id uuid PRIMARY KEY, recipient text NOT NULL, subject text NOT NULL, html text NOT NULL, message_type text NOT NULL DEFAULT 'other' CHECK(message_type IN ('registration','other')), sent_at timestamptz, attempts integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE mail_outbox ADD COLUMN IF NOT EXISTS message_type text NOT NULL DEFAULT 'other' CHECK(message_type IN ('registration','other'));
UPDATE mail_outbox
SET message_type='registration'
WHERE sent_at IS NULL AND message_type='other'
  AND subject IN (
   'New UniPOS approval request',
   'Welcome to UniPOS',
   'Your UniPOS application',
   'Set your UniPOS password',
   'Your UniPOS account email was updated'
  );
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
CREATE TABLE IF NOT EXISTS hotel_rooms (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 room_number text NOT NULL,
 room_type text NOT NULL,
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 50),
 nightly_rate integer NOT NULL CHECK(nightly_rate>=0),
 status text NOT NULL DEFAULT 'ready' CHECK(status IN ('ready','maintenance')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,room_number),
 UNIQUE(id,user_id)
);
CREATE INDEX IF NOT EXISTS hotel_rooms_tenant ON hotel_rooms(user_id,room_number);
CREATE TABLE IF NOT EXISTS hotel_reservations (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 room_id uuid NOT NULL,
 guest_name text NOT NULL,
 guest_email text,
 guest_phone text NOT NULL,
 check_in date NOT NULL,
 check_out date NOT NULL,
 status text NOT NULL DEFAULT 'booked' CHECK(status IN ('booked','checked_in','checked_out','cancelled')),
 total_amount integer NOT NULL CHECK(total_amount>=0),
 deposit_amount integer NOT NULL DEFAULT 0 CHECK(deposit_amount>=0 AND deposit_amount<=total_amount),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(check_out>check_in),
 FOREIGN KEY(room_id,user_id) REFERENCES hotel_rooms(id,user_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS hotel_reservations_tenant_dates ON hotel_reservations(user_id,check_in,check_out);
CREATE INDEX IF NOT EXISTS hotel_reservations_room_dates ON hotel_reservations(room_id,check_in,check_out)
 WHERE status IN ('booked','checked_in');
CREATE TABLE IF NOT EXISTS restaurant_tables (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 label text NOT NULL,
 seats integer NOT NULL CHECK(seats BETWEEN 1 AND 100),
 status text NOT NULL DEFAULT 'available' CHECK(status IN ('available','occupied','reserved','maintenance')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,label),
 UNIQUE(id,user_id)
);
CREATE INDEX IF NOT EXISTS restaurant_tables_tenant ON restaurant_tables(user_id,label);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS table_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS orders_id_user ON orders(id,user_id);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='orders_table_tenant_fk') THEN
	ALTER TABLE orders ADD CONSTRAINT orders_table_tenant_fk
	 FOREIGN KEY(table_id,user_id) REFERENCES restaurant_tables(id,user_id);
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS restaurant_kitchen_tickets (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 order_id uuid NOT NULL,
 table_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','preparing','ready','served','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(order_id),
 FOREIGN KEY(order_id,user_id) REFERENCES orders(id,user_id) ON DELETE CASCADE,
 FOREIGN KEY(table_id,user_id) REFERENCES restaurant_tables(id,user_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS restaurant_kitchen_tenant ON restaurant_kitchen_tickets(user_id,status,created_at);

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
 ('restaurant','1.0.0','Restaurant','Dining tables, shared product menu checkout, and kitchen ticket status.','paid',true),
 ('salon','1.0.0','Salon and services','Appointments and salon service workflows are not yet delivered.','paid',false),
 ('multi_location','1.0.0','Multiple locations','Branch management is not yet delivered.','paid',false),
 ('extra_users','1.0.0','Additional users','Employee accounts and invitations are not yet delivered.','paid',false),
 ('grocery_tools','1.0.0','Grocery operations','Barcode and scale workflows, expiry tracking, supplier purchasing, and bulk pricing are not yet delivered.','paid',false),
 ('hotel','1.0.0','Hotel operations','Room inventory, reservations, guest details, deposits, and check-in/out.','paid',true),
 ('travel','1.0.0','Travel operations','Tour packages, itineraries, booking documents, deposits, and installments are not yet delivered.','paid',false),
 ('pharmacy','1.0.0','Pharmacy controls','Medicine batches, expiry alerts, prescription workflows, and recalls are not yet delivered.','paid',false),
 ('repair','1.0.0','Repair services','Service jobs, estimates, repair status, and service history are not yet delivered.','paid',false),
 ('fitness','1.0.0','Fitness memberships','Memberships, attendance, class schedules, and renewals are not yet delivered.','paid',false)
ON CONFLICT(module_key) DO NOTHING;

UPDATE module_definitions
SET name='Hotel operations',
	description='Room inventory, reservations, guest details, deposits, and check-in/out.',
	published=true,
	updated_at=now()
WHERE module_key='hotel';

UPDATE module_definitions
SET name='Restaurant',
    description='Dining tables, shared product menu checkout, and kitchen ticket status.',
    published=true,
    updated_at=now()
WHERE module_key='restaurant';

UPDATE module_definitions
SET name='Restaurant',
	description='Dining tables, shared product menu checkout, and kitchen ticket status.',
	published=true,
	updated_at=now()
WHERE module_key='restaurant';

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
