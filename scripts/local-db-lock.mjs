import { randomUUID } from "node:crypto";
import { open, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";

export async function acquireLocalDatabaseLock(dataDirectory) {
  const lockPath = join(dataDirectory, "postgres.lock");
  const contents = `${process.pid}:${randomUUID()}\n`;
  let handle;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      handle = await open(lockPath, "wx", 0o600);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      let existing;
      try {
        existing = await readFile(lockPath, "utf8");
      } catch (readError) {
        if (readError.code === "ENOENT") continue;
        throw readError;
      }
      const owner = existing.match(/^(\d+):[0-9a-f-]+\s*$/i)?.[1];
      let ownerIsRunning = true;
      if (owner) {
        try {
          process.kill(Number(owner), 0);
        } catch (processError) {
          if (processError.code === "ESRCH") ownerIsRunning = false;
          else if (processError.code !== "EPERM") throw processError;
        }
      }
      if (!owner || ownerIsRunning) {
        throw new Error(
          `The local database is already locked${owner ? ` by process ${owner}` : ""} (${lockPath}). Stop the other UniPOS API or reset process. If no such process is running, remove this stale lock file and retry.`,
        );
      }
      let confirmed;
      try {
        confirmed = await readFile(lockPath, "utf8");
      } catch (readError) {
        if (readError.code === "ENOENT") continue;
        throw readError;
      }
      if (confirmed !== existing) continue;
      try {
        await unlink(lockPath);
      } catch (unlinkError) {
        if (unlinkError.code !== "ENOENT") throw unlinkError;
      }
    }
  }
  if (!handle)
    throw new Error(
      `Could not acquire the local database lock (${lockPath}) after recovering stale locks. Retry startup.`,
    );

  try {
    await handle.writeFile(contents);
  } catch (error) {
    try {
      await handle.close();
    } finally {
      await unlink(lockPath);
    }
    throw error;
  }

  let released = false;
  return async () => {
    if (released) return;
    released = true;
    await handle.close();
    let current;
    try {
      current = await readFile(lockPath, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    if (current === contents) await unlink(lockPath);
  };
}
