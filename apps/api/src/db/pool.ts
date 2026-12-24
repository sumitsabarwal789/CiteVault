import pg from "pg";

export type Db = pg.Pool;

export function createPool(databaseUrl: string): Db {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: "citevault-api",
  });
  // An idle client erroring (e.g. DB restart) must not crash the process;
  // the pool discards it and the next query reconnects.
  pool.on("error", (err) => {
    console.error("[pg] idle client error:", err.message);
  });
  return pool;
}
