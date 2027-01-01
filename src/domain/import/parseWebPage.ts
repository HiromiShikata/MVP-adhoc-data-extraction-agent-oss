import { parseExerciseGymRow } from "./parseStorePage";

export type ParsedWebPageRow = {
  rowKey: string;
  fields: Record<string, string>;
};

const valueToString = (value: unknown): string => {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  return JSON.stringify(value);
};

const flattenedFields = (
  value: Record<string, unknown>,
  prefix = "",
): Record<string, string> => {
  const fields: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === "@context" || key === "@type") continue;
    const fieldKey = prefix ? `${prefix}.${key}` : key;
    if (item !== null && typeof item === "object" && !Array.isArray(item)) {
      Object.assign(
        fields,
        flattenedFields(item as Record<string, unknown>, fieldKey),
      );
    } else {
      fields[fieldKey] = valueToString(item);
    }
  }
  return fields;
};

const rowFromObject = (
  value: Record<string, unknown>,
  rowKey: string,
): ParsedWebPageRow => ({
  rowKey,
  fields: flattenedFields(value),
});

const objectsFromJson = (value: unknown): Record<string, unknown>[] => {
  if (Array.isArray(value)) return value.flatMap(objectsFromJson);
  if (!value || typeof value !== "object") return [];
  const object = value as Record<string, unknown>;
  if (Array.isArray(object["@graph"])) return objectsFromJson(object["@graph"]);
  return [object];
};

const parseJson = (value: string): unknown | null => {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
};

const tableRows = (html: string, pageUrl: string): ParsedWebPageRow[] => {
  const rows: ParsedWebPageRow[] = [];
  const tables = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
  for (const [tableOffset, table] of tables.entries()) {
    const tableHtml = table[1] ?? "";
    const sourceRows = [
      ...tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi),
    ].map((match) => match[1] ?? "");
    const cells = sourceRows.map((row) =>
      [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((match) =>
        (match[1] ?? "")
          .replace(/<[^>]+>/g, "")
          .replace(/&nbsp;/gi, " ")
          .trim(),
      ),
    );
    const header = cells.find((row) => row.length > 0);
    if (!header) continue;
    for (const [index, row] of cells.entries()) {
      if (row === header || row.length === 0) continue;
      const fields = Object.fromEntries(
        header.map((name, column) => [name, row[column] ?? ""]),
      );
      rows.push({
        rowKey: `${pageUrl}#table-${tableOffset + 1}-${index + 1}`,
        fields,
      });
    }
  }
  return rows;
};

export const parseWebPage = (
  html: string,
  pageUrl: string,
): ParsedWebPageRow[] => {
  const legacyRow = parseExerciseGymRow(html, pageUrl);
  if (legacyRow) return [legacyRow];
  const rows: ParsedWebPageRow[] = [];
  for (const match of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    const parsed = parseJson(match[1] ?? "");
    if (parsed === null) continue;
    for (const object of objectsFromJson(parsed)) {
      rows.push(rowFromObject(object, `${pageUrl}#json-ld-${rows.length + 1}`));
    }
  }
  rows.push(...tableRows(html, pageUrl));
  return rows;
};
