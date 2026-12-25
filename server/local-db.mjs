// The same database on this computer, for tests and for trying the game with its server: node server/local.mjs
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/** @param {string} file */
export function database(file) {
  const raw = new DatabaseSync(file); raw.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  /** @returns {any} */
  const statement = (sql, values = []) => ({
    bind: (...v) => statement(sql, v),
    first: async () => raw.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: raw.prepare(sql).all(...values).map((r) => ({ ...r })) }),
    run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...values).changes) } }),
  });
  return { DB: { prepare: (sql) => statement(sql) }, raw };
}
