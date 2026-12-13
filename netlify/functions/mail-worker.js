import { pool } from "../../server/src/db.js";
import { flushMail } from "../../server/src/mail.js";

export default async function mailWorker() {
  await flushMail(pool);
  return new Response("Mail queue processed");
}

export const config = {
  schedule: "* * * * *",
};
