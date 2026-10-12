// Development/test PostgreSQL adapter. Transactions and independent queries share
// one lock because an embedded database has a single connection.
export function embeddedPool(pg) {
  let tail = Promise.resolve();
  async function lock() {
    const previous = tail;
    let release;
    tail = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    return release;
  }
  async function query(...args) {
    const r = await pg.query(...args);
    return { ...r, rowCount: r.rows.length || r.affectedRows || 0 };
  }
  return {
    query: async (...args) => {
      const release = await lock();
      try {
        return await query(...args);
      } finally {
        release();
      }
    },
    connect: async () => {
      const release = await lock();
      return { query, release };
    },
  };
}
