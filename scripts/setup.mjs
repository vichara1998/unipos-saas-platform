import { readFile, writeFile, access } from "node:fs/promises";
import { randomBytes } from "node:crypto";
try {
  await access(".env");
  console.log(".env already exists; it has been preserved.");
} catch {
  let env = await readFile(".env.example", "utf8");
  const admin = randomBytes(16).toString("base64url"),
    owner = randomBytes(16).toString("base64url");
  env = env
    .replace(
      /^JWT_SECRET=.*$/m,
      "JWT_SECRET=" + randomBytes(48).toString("hex"),
    )
    .replace(
      /^ADMIN_JWT_SECRET=.*$/m,
      "ADMIN_JWT_SECRET=" + randomBytes(48).toString("hex"),
    )
    .replace(/^ADMIN_PASSWORD=.*$/m, "ADMIN_PASSWORD=" + admin)
    .replace(/^DEMO_PASSWORD=.*$/m, "DEMO_PASSWORD=" + owner);
  await writeFile(".env", env, { mode: 0o600 });
  console.log(
    "Local configuration created. Save these development credentials:",
  );
  console.log("Business: owner@example.com / " + owner);
  console.log("Admin: admin@example.com / " + admin);
  console.log(
    "Next: docker compose up -d; npm run db:migrate; npm run db:seed; npm run dev",
  );
}
