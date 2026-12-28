export interface SqlExecutorPort {
  execute(input: {
    tenantId: string;
    importId: string;
    guardedSql: string;
  }): Promise<Record<string, string | number | null>[]>;
}
