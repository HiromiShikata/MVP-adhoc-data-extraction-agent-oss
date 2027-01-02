const csvField = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  const text =
    typeof value === "string" && /^[=+\-@]/.test(value)
      ? `'${value}`
      : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export const toCsv = (
  columns: readonly string[],
  rows: readonly Record<string, unknown>[],
): string =>
  `${[columns.join(","), ...rows.map((row) => columns.map((column) => csvField(row[column])).join(","))].join("\r\n")}\r\n`;
