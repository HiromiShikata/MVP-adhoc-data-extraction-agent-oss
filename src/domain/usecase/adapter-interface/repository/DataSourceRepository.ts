export type DataSourceRecord = {
  id: string;
  tenantId: string;
  name: string;
  sourceUrl: string;
  urls?: string[];
  stopped: boolean;
};

export interface DataSourceRepository {
  save(source: DataSourceRecord): Promise<void>;
  findById(id: string): Promise<DataSourceRecord | null>;
  listByTenant(tenantId: string): Promise<DataSourceRecord[]>;
  listAll(): Promise<DataSourceRecord[]>;
}
