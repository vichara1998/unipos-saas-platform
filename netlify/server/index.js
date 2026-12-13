import express from "express";
import { fileURLToPath } from "node:url";
import { createApp } from "../../server/src/app.js";
import { pool } from "../../server/src/db.js";
import { validateRuntimeConfig } from "../../server/src/runtime-config.js";

validateRuntimeConfig();

const app = createApp(pool);
const dist = fileURLToPath(new URL("../../client/dist/", import.meta.url));

app.use(express.static(dist));
app.get("/{*path}", (req, res) => res.sendFile(dist + "index.html"));

export default app;

export const config = {
  includedFiles: ["../../client/dist/**"],
};
