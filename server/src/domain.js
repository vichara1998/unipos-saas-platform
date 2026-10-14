import { z } from "zod";
export const email = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());
export const password = z
  .string()
  .min(12)
  .max(72)
  .refine(
    (v) => Buffer.byteLength(v, "utf8") <= 72,
    "Password exceeds bcrypt byte limit",
  );
export const uuid = z.string().uuid();
export const productSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(80),
  price: z.number().int().min(0).max(100000000),
  stock: z.number().int().min(0).max(1000000).nullable(),
  enabled: z.boolean().default(true),
  image: z
    .string()
    .url()
    .max(2000)
    .refine((v) => v.startsWith("https://"), "Image must use HTTPS")
    .nullable()
    .default(null),
});
export const promoSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    type: z.enum(["percent", "fixed"]),
    value: z.number().int().min(0).max(100000000),
    active: z.boolean().default(true),
  })
  .refine(
    (p) => p.type !== "percent" || p.value <= 100,
    "Percentage cannot exceed 100",
  );
export const orderSchema = z
  .object({
    client_id: uuid,
    table_id: uuid.nullable().default(null),
    items: z
      .array(
        z.object({ id: uuid, quantity: z.number().int().min(1).max(1000) }),
      )
      .min(1)
      .max(100),
    promo_id: uuid.nullable().default(null),
    payment_method: z.enum(["cash", "card"]),
    cash_received: z
      .number()
      .int()
      .min(0)
      .max(2000000000)
      .nullable()
      .default(null),
  })
  .refine(
    (o) => new Set(o.items.map((i) => i.id)).size === o.items.length,
    "Duplicate products",
  );
export const licensed = (u) =>
  u.status === "active" && new Date(u.license_expiry) > new Date();
export function totals(items, promo) {
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  if (!Number.isSafeInteger(subtotal) || subtotal > 1000000000)
    throw Object.assign(new Error("Order total exceeds limit"), {
      status: 400,
    });
  const discount = promo
    ? Math.min(
        subtotal,
        promo.type === "percent"
          ? Math.round((subtotal * promo.value) / 100)
          : promo.value,
      )
    : 0;
  return { subtotal, discount_amount: discount, total: subtotal - discount };
}
export function publicUser(u) {
  const serverTime = Date.now();
  const expiry = new Date(u.license_expiry).getTime();
  const licenseRemainingMs = Number.isFinite(expiry)
    ? Math.max(0, expiry - serverTime)
    : 0;
  return {
    id: u.id,
    email: u.email,
    business_name: u.business_name,
    currency: u.currency,
    status: u.status,
    license_expiry: u.license_expiry,
    server_time: new Date(serverTime).toISOString(),
    license_remaining_ms: licenseRemainingMs,
    module_keys: u.module_keys,
    licensed: u.status === "active" && licenseRemainingMs > 0,
  };
}
export const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
