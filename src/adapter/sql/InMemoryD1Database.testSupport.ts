import { DatabaseSync } from "node:sqlite";
import { readMigrationSql } from "./migrationSql.testSupport";

type BindValue = string | number | bigint | Uint8Array | null;

const toBindValue = (value: unknown): BindValue =>
  value === undefined ? null : (value as BindValue);

class InMemoryD1PreparedStatement {
  private values: BindValue[] = [];

  constructor(
    private readonly database: DatabaseSync,
    private readonly query: string,
  ) {}

  bind(...values: unknown[]): InMemoryD1PreparedStatement {
    this.values = values.map(toBindValue);
    return this;
  }

  async all<T = Record<string, unknown>>() {
    const results = this.database
      .prepare(this.query)
      .all(...this.values) as T[];
    return { results, success: true, meta: {} };
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    const row = this.database.prepare(this.query).get(...this.values);
    return (row as T | undefined) ?? null;
  }

  async run() {
    const info = this.database.prepare(this.query).run(...this.values);
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
      },
    };
  }
}

export const createInMemoryD1Database = async (): Promise<D1Database> => {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  for (const migration of await readMigrationSql()) database.exec(migration);
  const d1 = {
    prepare: (query: string) =>
      new InMemoryD1PreparedStatement(database, query),
    exec: async (query: string) => {
      database.exec(query);
      return { count: 0, duration: 0 };
    },
    batch: async (statements: InMemoryD1PreparedStatement[]) => {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
  };
  return d1 as unknown as D1Database;
};
