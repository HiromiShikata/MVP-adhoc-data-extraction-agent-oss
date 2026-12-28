export type ImportedRowRecord = {
  id: string;
  rowKey: string;
  dataSourceId: string;
  fields: Record<string, string | number | null>;
};

export interface ImportedRowRepository {
  saveImport(input: {
    importId: string;
    tenantId: string;
    dataSourceId: string;
    executedByUserId: string;
    executedAt: string;
    rows: ImportedRowRecord[];
  }): Promise<void>;
  latestImportId(
    tenantId: string,
    dataSourceId: string,
  ): Promise<string | null>;
  previousImportId(
    tenantId: string,
    dataSourceId: string,
  ): Promise<string | null>;
  rowsOfImport(
    tenantId: string,
    importId: string,
  ): Promise<ImportedRowRecord[]>;
  rowCountOfImport(tenantId: string, importId: string): Promise<number>;
  listBySource?(
    tenantId: string,
    dataSourceId: string,
  ): Promise<
    { id: string; executedAt: string; rowCount: number; status: string }[]
  >;
}
