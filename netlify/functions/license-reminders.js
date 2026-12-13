import { pool } from "../../server/src/db.js";
import { queueDueLicenseReminders } from "../../server/src/reminders.js";

export default async function licenseReminders() {
  const queued = await queueDueLicenseReminders(pool);
  return Response.json({ queued });
}

export const config = {
  schedule: "0 8 * * *",
};
