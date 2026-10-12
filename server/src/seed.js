import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { pool } from "./db.js";
import { password } from "./domain.js";
try {
  const ph = await bcrypt.hash(password.parse(process.env.ADMIN_PASSWORD), 12);
  await pool.query(
    "INSERT INTO admin_users(id,email,password_hash) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING",
    [randomUUID(), process.env.ADMIN_EMAIL.toLowerCase(), ph],
  );
  if (process.env.NODE_ENV !== "production" && process.env.DEMO_PASSWORD) {
    const userId = randomUUID();
    const { rows } = await pool.query(
      "INSERT INTO users(id,email,password_hash,business_name,currency,status,license_expiry) VALUES($1,$2,$3,'The Corner Store','LKR','active',$4) ON CONFLICT(email) DO NOTHING RETURNING id",
      [
        userId,
        (process.env.DEMO_EMAIL || "owner@example.com").toLowerCase(),
        await bcrypt.hash(password.parse(process.env.DEMO_PASSWORD), 12),
        new Date(Date.now() + 365 * 86400000),
      ],
    );
    if (rows[0])
      for (const [name, category, price, stock] of [
        ["Ceylon tea", "Pantry", 65000, 48],
        ["Roasted coffee", "Pantry", 185000, 24],
        ["Sourdough loaf", "Bakery", 89000, 18],
        ["Butter croissant", "Bakery", 45000, 36],
        ["Fresh orange juice", "Drinks", 75000, 30],
        ["Sparkling water", "Drinks", 35000, 60],
        ["Dark chocolate", "Pantry", 110000, 22],
        ["Lemon cake", "Bakery", 52000, 12],
      ])
        await pool.query(
          "INSERT INTO products(id,user_id,name,category,price,stock) VALUES($1,$2,$3,$4,$5,$6)",
          [randomUUID(), rows[0].id, name, category, price, stock],
        );
  }
  console.log("Seed complete. Existing credentials are never overwritten.");
} finally {
  await pool.end();
}
