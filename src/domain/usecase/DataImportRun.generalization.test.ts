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

const sourceFixture: DataSourceRecord = {
  id: "source-1",
  tenantId: "tenant-1",
  name: "Stores",
  sourceUrl: "https://www.example.com/a",
  urls: ["https://www.example.com/a"],
  stopped: false,
};

class InMemoryDataSourceRepository implements DataSourceRepository {
  async save() {}
  async findById(id: string) {
    return id === sourceFixture.id ? sourceFixture : null;
  }
  async listByTenant() {
    return [sourceFixture];
  }
}

class RecordingImportedRowRepository implements ImportedRowRepository {
  readonly saved: { importId: string; rows: ImportedRowRecord[] }[] = [];
  async saveImport(input: { importId: string; rows: ImportedRowRecord[] }) {
    this.saved.push({ importId: input.importId, rows: input.rows });
  }
  async latestImportId() {
    return null;
  }
  async previousImportId() {
    return null;
  }
  async rowsOfImport() {
    return [];
  }
  async rowCountOfImport() {
    return 0;
  }
}

class PagesImportPagePort implements ImportPagePort {
  readonly calls: { url: string; tenantId: string }[] = [];
  constructor(private readonly pages: Record<string, string>) {}
  async fetchPage(url: string, tenantId: string) {
    this.calls.push({ url, tenantId });
    const page = this.pages[url];
    if (page === undefined) throw new Error(`no page for ${url}`);
    return page;
  }
}

const legacyPage = (name: string): string =>
  `<html><script type="application/ld+json">${JSON.stringify({ "@type": "ExerciseGym", name, telephone: "000-0000-0005", address: { postalCode: "100-0001", addressRegion: "Example Prefecture", addressLocality: "Example City", streetAddress: "1-1-1 Example" } })}</script></html>`;
const tablePage = (): string =>
  `<html><table><thead><tr><th>store_name</th></tr></thead><tbody><tr><td>A</td></tr><tr><td>B</td></tr></tbody></table></html>`;

const input = (pageUrls: string[], generalizedParsing = true) => ({
  tenantId: "tenant-1",
  dataSourceId: "source-1",
  executedByUserId: "user-1",
  importId: "import-1",
  executedAt: "2026-01-01T00:00:00.000Z",
  pageUrls,
  generalizedParsing,
});

describe("runDataImport with generalized pages", () => {
  it("keeps the store-page parser when generalized parsing is off", async () => {
    const url = "https://example.org/table";
    const imports = new RecordingImportedRowRepository();
    const result = await runDataImport(
      {
        dataSources: new InMemoryDataSourceRepository(),
        imports,
        fetchPage: new PagesImportPagePort({ [url]: tablePage() }),
      },
      input([url], false),
    );
    expect(result).toEqual({ ok: false, reason: "parse_failed" });
    expect(imports.saved).toEqual([]);
  });

  it("passes the input tenantId to every page fetch", async () => {
    const pageUrls = ["https://www.example.com/a", "https://example.org/b"];
    const fetchPage = new PagesImportPagePort({
      [pageUrls[0] ?? ""]: legacyPage("A"),
      [pageUrls[1] ?? ""]: tablePage(),
    });
    await runDataImport(
      {
        dataSources: new InMemoryDataSourceRepository(),
        imports: new RecordingImportedRowRepository(),
        fetchPage,
      },
      input(pageUrls),
    );
    expect(fetchPage.calls).toEqual(
      pageUrls.map((url) => ({ url, tenantId: "tenant-1" })),
    );
  });

  it("keeps the import id format for a page that yields exactly one row", async () => {
    const imports = new RecordingImportedRowRepository();
    const url = "https://www.example.com/a";
    const result = await runDataImport(
      {
        dataSources: new InMemoryDataSourceRepository(),
        imports,
        fetchPage: new PagesImportPagePort({ [url]: legacyPage("A") }),
      },
      input([url]),
    );
    expect(result).toEqual({ ok: true, rowCount: 1 });
    expect(imports.saved[0]?.rows.map((row) => row.id)).toEqual(["import-1-0"]);
  });

  it("saves one row per data row of a table page with distinct row ids", async () => {
    const imports = new RecordingImportedRowRepository();
    const url = "https://example.org/table";
    const result = await runDataImport(
      {
        dataSources: new InMemoryDataSourceRepository(),
        imports,
        fetchPage: new PagesImportPagePort({ [url]: tablePage() }),
      },
      input([url]),
    );
    expect(result).toEqual({ ok: true, rowCount: 2 });
    const ids = imports.saved[0]?.rows.map((row) => row.id) ?? [];
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("returns parse_failed and saves no rows when a page has no structured rows", async () => {
    const cases = [
      "",
      "<html><body>No structured data</body></html>",
      "<html><p>nothing to import</p></html>",
    ];
    for (const html of cases) {
      const imports = new RecordingImportedRowRepository();
      const result = await runDataImport(
        {
          dataSources: new InMemoryDataSourceRepository(),
          imports,
          fetchPage: new PagesImportPagePort({ "https://example.org/x": html }),
        },
        input(["https://example.org/x"]),
      );
      expect(result, html).toEqual({ ok: false, reason: "parse_failed" });
      expect(imports.saved, html).toEqual([]);
    }
  });

  it("returns parse_failed and saves no rows when one of several pages has no structured rows", async () => {
    const imports = new RecordingImportedRowRepository();
    const result = await runDataImport(
      {
        dataSources: new InMemoryDataSourceRepository(),
        imports,
        fetchPage: new PagesImportPagePort({
          "https://www.example.com/a": legacyPage("A"),
          "https://example.org/empty": "<html></html>",
        }),
      },
      input(["https://www.example.com/a", "https://example.org/empty"]),
    );
    expect(result).toEqual({ ok: false, reason: "parse_failed" });
    expect(imports.saved).toEqual([]);
  });

  it("saves rows with distinct rowKey values across the pages of one import", async () => {
    const tableWithRows = (cells: string[]): string =>
      `<html><table><thead><tr><th>store_name</th></tr></thead><tbody>${cells
        .map((cell) => `<tr><td>${cell}</td></tr>`)
        .join("")}</tbody></table></html>`;
    const cases = [
      {
        name: "two pages each with one table row at the same position",
        pages: {
          "https://example.org/first": tableWithRows(["A"]),
          "https://example.org/second": tableWithRows(["B"]),
        },
        expectedRowCount: 2,
      },
      {
        name: "two pages each with two table rows at the same positions",
        pages: {
          "https://example.org/first": tableWithRows(["A", "B"]),
          "https://example.org/second": tableWithRows(["C", "D"]),
        },
        expectedRowCount: 4,
      },
    ];
    for (const testCase of cases) {
      const imports = new RecordingImportedRowRepository();
      const result = await runDataImport(
        {
          dataSources: new InMemoryDataSourceRepository(),
          imports,
          fetchPage: new PagesImportPagePort(testCase.pages),
        },
        input(Object.keys(testCase.pages)),
      );
      const rows = imports.saved[0]?.rows ?? [];
      const rowKeys = rows.map((row) => row.rowKey);
      expect(result, testCase.name).toEqual({
        ok: true,
        rowCount: testCase.expectedRowCount,
      });
      expect(rows, testCase.name).toHaveLength(testCase.expectedRowCount);
      expect(new Set(rowKeys).size, testCase.name).toBe(rowKeys.length);
    }
  });
});
