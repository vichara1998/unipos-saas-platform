import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireLocalDatabaseLock } from "../../scripts/local-db-lock.mjs";

test("local database lock rejects a second process and releases cleanly", async () => {
  const directory = await mkdtemp(join(tmpdir(), "unipos-lock-"));
  const lockPath = join(directory, "postgres.lock");
  try {
    const release = await acquireLocalDatabaseLock(directory);
    assert.match(
      await readFile(lockPath, "utf8"),
      new RegExp(`^${process.pid}:`),
    );
    await assert.rejects(
      acquireLocalDatabaseLock(directory),
      /already locked by process/,
    );
    await release();
    await assert.rejects(readFile(lockPath), { code: "ENOENT" });

    const releaseAgain = await acquireLocalDatabaseLock(directory);
    await releaseAgain();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("local database lock recovers a stale owner process", async () => {
  const directory = await mkdtemp(join(tmpdir(), "unipos-lock-"));
  const lockPath = join(directory, "postgres.lock");
  try {
    await writeFile(
      lockPath,
      "2147483647:deadbeef-dead-beef-dead-beefdeadbeef\n",
    );
    const release = await acquireLocalDatabaseLock(directory);
    assert.match(
      await readFile(lockPath, "utf8"),
      new RegExp(`^${process.pid}:`),
    );
    await release();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("local database lock preserves an unreadable lock for manual inspection", async () => {
  const directory = await mkdtemp(join(tmpdir(), "unipos-lock-"));
  const lockPath = join(directory, "postgres.lock");
  try {
    await writeFile(lockPath, "incomplete\n");
    await assert.rejects(
      acquireLocalDatabaseLock(directory),
      (error) =>
        error.message.includes(lockPath) &&
        error.message.includes("remove this stale lock file"),
    );
    assert.equal(await readFile(lockPath, "utf8"), "incomplete\n");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
