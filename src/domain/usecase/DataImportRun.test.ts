import { describe, expect, it } from "vitest";
import type { ImportPagePort } from "./adapter-interface/import/ImportPagePort";
import type {
  DataSourceRecord,
  DataSourceRepository,
} from "./adapter-interface/repository/DataSourceRepository";
import type {
  ImportedRowRecord,
  ImportedRowRepository,
} from "./adapter-interface/repository/ImportedRowRepository";
import { runDataImport } from "./DataImportRun";

const page = (name: string, phone: string, city: string): string =>
  `<html><script type="application/ld+json">${JSON.stringify({ "@type": "ExerciseGym", name, telephone: phone, address: { postalCode: "100-0001", addressRegion: "東京都", addressLocality: city, streetAddress: "千代田1-1" } })}</script></html>`;
const sourceFixture = (
  overrides: Partial<DataSourceRecord> = {},
): DataSourceRecord => ({
  id: "source-1",
  tenantId: "tenant-1",
  name: "Stores",
  sourceUrl: "https://example.com",
  stopped: false,
  ...overrides,
});

class InMemoryDataSourceRepository implements DataSourceRepository {
  readonly sources: DataSourceRecord[];
  constructor(sources: DataSourceRecord[]) {
    this.sources = sources;
  }
  async save(source: DataSourceRecord) {
    this.sources.push(source);
  }
  async findById(id: string) {
    return this.sources.find((source) => source.id === id) ?? null;
  }
  async listByTenant(tenantId: string) {
    return this.sources.filter((source) => source.tenantId === tenantId);
  }
}

class InMemoryImportedRowRepository implements ImportedRowRepository {
  readonly imports = new Map<
    string,
    { tenantId: string; dataSourceId: string; rows: ImportedRowRecord[] }
  >();
  readonly savedInputs: unknown[] = [];
  previousImport: string | null = null;
  previousCount = 0;
  async saveImport(input: {
    importId: string;
    tenantId: string;
    dataSourceId: string;
    executedByUserId: string;
    executedAt: string;
    rows: ImportedRowRecord[];
  }) {
    this.savedInputs.push(input);
    this.imports.set(input.importId, input);
  }
  async latestImportId(tenantId: string, dataSourceId: string) {
    return (
      [...this.imports.entries()].find(
        ([, item]) =>
          item.tenantId === tenantId && item.dataSourceId === dataSourceId,
      )?.[0] ?? null
    );
  }
  async previousImportId() {
    return this.previousImport;
  }
  async rowsOfImport(tenantId: string, importId: string) {
    return this.imports.get(importId)?.tenantId === tenantId
      ? (this.imports.get(importId)?.rows ?? [])
      : [];
  }
  async rowCountOfImport() {
    return this.previousCount;
  }
}

class InMemoryImportPagePort implements ImportPagePort {
  readonly pages: Record<string, string>;
  constructor(pages: Record<string, string>) {
    this.pages = pages;
  }
  async fetchPage(url: string) {
    return this.pages[url] ?? "";
  }
}

describe("runDataImport", () => {
  it("rejects missing and stopped sources", async () => {
    const cases = [
      { sources: [], reason: "source_not_found" },
      { sources: [sourceFixture({ stopped: true })], reason: "source_stopped" },
    ] as const;
    for (const testCase of cases) {
      const result = await runDataImport(
        {
          dataSources: new InMemoryDataSourceRepository(testCase.sources),
          imports: new InMemoryImportedRowRepository(),
          fetchPage: new InMemoryImportPagePort({}),
        },
        {
          tenantId: "tenant-1",
          dataSourceId: "source-1",
          executedByUserId: "user-1",
          importId: "import-1",
          executedAt: "2026-01-01T00:00:00.000Z",
          pageUrls: [],
        },
      );
      expect(result).toEqual({ ok: false, reason: testCase.reason });
    }
  });

  it("fetches, parses, and saves one row per page", async () => {
    const pageUrls = [
      "https://example.com/stores/tokyo",
      "https://example.com/stores/osaka",
    ];
    const imports = new InMemoryImportedRowRepository();
    const result = await runDataImport(
      {
        dataSources: new InMemoryDataSourceRepository([sourceFixture()]),
        imports,
        fetchPage: new InMemoryImportPagePort({
          [pageUrls[0]]: page("Tokyo Gym", "03-1111-2222", "千代田区"),
          [pageUrls[1]]: page("Osaka Gym", "06-3333-4444", "大阪市"),
        }),
      },
      {
        tenantId: "tenant-1",
        dataSourceId: "source-1",
        executedByUserId: "user-1",
        importId: "import-1",
        executedAt: "2026-01-01T00:00:00.000Z",
        pageUrls,
      },
    );
    expect(result).toEqual({ ok: true, rowCount: 2 });
    expect(imports.savedInputs).toHaveLength(1);
    expect(imports.savedInputs[0]).toMatchObject({
      importId: "import-1",
      tenantId: "tenant-1",
      dataSourceId: "source-1",
      executedByUserId: "user-1",
      rows: [
        {
          rowKey: "tokyo",
          fields: { store_name: "Tokyo Gym", city: "千代田区" },
        },
        {
          rowKey: "osaka",
          fields: { store_name: "Osaka Gym", city: "大阪市" },
        },
      ],
    });
  });

  it("does not save when parsing fails or when the import would drop below half the previous rows", async () => {
    const parseFailureImports = new InMemoryImportedRowRepository();
    const parseFailure = await runDataImport(
      {
        dataSources: new InMemoryDataSourceRepository([sourceFixture()]),
        imports: parseFailureImports,
        fetchPage: new InMemoryImportPagePort({
          "https://example.com/stores/bad": "<html>No JSON-LD</html>",
        }),
      },
      {
        tenantId: "tenant-1",
        dataSourceId: "source-1",
        executedByUserId: "user-1",
        importId: "import-1",
        executedAt: "2026-01-01T00:00:00.000Z",
        pageUrls: ["https://example.com/stores/bad"],
      },
    );
    expect(parseFailure).toEqual({ ok: false, reason: "parse_failed" });
    expect(parseFailureImports.savedInputs).toHaveLength(0);

    const dropImports = new InMemoryImportedRowRepository();
    dropImports.previousImport = "previous-import";
    dropImports.previousCount = 10;
    const pageUrls = [
      "https://example.com/stores/a",
      "https://example.com/stores/b",
      "https://example.com/stores/c",
      "https://example.com/stores/d",
    ];
    const pages = Object.fromEntries(
      pageUrls.map((url) => [url, page("Gym", "03-0000-0000", "港区")]),
    );
    const drop = await runDataImport(
      {
        dataSources: new InMemoryDataSourceRepository([sourceFixture()]),
        imports: dropImports,
        fetchPage: new InMemoryImportPagePort(pages),
      },
      {
        tenantId: "tenant-1",
        dataSourceId: "source-1",
        executedByUserId: "user-1",
        importId: "import-2",
        executedAt: "2026-01-01T00:00:00.000Z",
        pageUrls,
      },
    );
    expect(drop).toEqual({ ok: false, reason: "suspicious_drop" });
    expect(dropImports.savedInputs).toHaveLength(0);
  });
});
