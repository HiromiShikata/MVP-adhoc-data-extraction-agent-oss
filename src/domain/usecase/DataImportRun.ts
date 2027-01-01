import { isSuspiciousDrop } from "../import/importDropCheck";
import { parseStorePage } from "../import/parseStorePage";
import type { ImportPagePort } from "./adapter-interface/import/ImportPagePort";
import type { DataSourceRepository } from "./adapter-interface/repository/DataSourceRepository";
import type {
  ImportedRowRecord,
  ImportedRowRepository,
} from "./adapter-interface/repository/ImportedRowRepository";

type ImportInput = {
  tenantId: string;
  dataSourceId: string;
  executedByUserId: string;
  importId: string;
  executedAt: string;
  pageUrls: string[];
};
type ImportResult =
  | { ok: true; rowCount: number }
  | {
      ok: false;
      reason:
        | "source_not_found"
        | "source_stopped"
        | "parse_failed"
        | "suspicious_drop";
    };

export const runDataImport = async (
  dependencies: {
    dataSources: DataSourceRepository;
    imports: ImportedRowRepository;
    fetchPage: ImportPagePort;
  },
  input: ImportInput,
): Promise<ImportResult> => {
  const source = await dependencies.dataSources.findById(input.dataSourceId);
  if (!source || source.tenantId !== input.tenantId)
    return { ok: false, reason: "source_not_found" };
  if (source.stopped) return { ok: false, reason: "source_stopped" };
  const rows: ImportedRowRecord[] = [];
  try {
    for (const [index, pageUrl] of input.pageUrls.entries()) {
      const parsed = parseStorePage(
        await dependencies.fetchPage.fetchPage(pageUrl, input.tenantId),
        pageUrl,
      );
      rows.push({
        id: `${input.importId}-${index}`,
        rowKey: parsed.rowKey,
        dataSourceId: input.dataSourceId,
        fields: parsed.fields,
      });
    }
  } catch {
    return { ok: false, reason: "parse_failed" };
  }
  const previousImportId = await dependencies.imports.previousImportId(
    input.tenantId,
    input.dataSourceId,
  );
  if (previousImportId !== null) {
    const previousCount = await dependencies.imports.rowCountOfImport(
      input.tenantId,
      previousImportId,
    );
    if (isSuspiciousDrop(previousCount, rows.length))
      return { ok: false, reason: "suspicious_drop" };
  }
  await dependencies.imports.saveImport({ ...input, rows });
  return { ok: true, rowCount: rows.length };
};
