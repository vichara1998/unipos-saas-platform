import { createApp } from "./app.js";
import { pool } from "./db.js";
import express from "express";
import { fileURLToPath } from "node:url";
import { flushMail } from "./mail.js";
import { validateRuntimeConfig } from "./runtime-config.js";
const { missingMailSettings } = validateRuntimeConfig();
const app = createApp(pool);
const dist = fileURLToPath(new URL("../../client/dist/", import.meta.url));
app.use(express.static(dist));
app.get("/{*path}", (req, res) => res.sendFile(dist + "index.html"));
const server = app.listen(Number(process.env.PORT || 3001), () =>
  console.log("UniPOS API ready"),
);
const timer = missingMailSettings.length
  ? null
  : setInterval(
      () =>
        flushMail(pool).catch((error) =>
          console.error("Mail delivery worker failed", error.message),
        ),
      15000,
    );
timer?.unref();
process.on("SIGTERM", () => {
  if (timer) clearInterval(timer);
  server.close(() => pool.end());
});
