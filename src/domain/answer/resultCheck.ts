export type ResultRow = Record<string, unknown>;

export type ResultIssue =
  | { kind: "blank_ratio_over_threshold"; column: string }
  | { kind: "value_changed_between_imports"; rowKey: string };

export type ResultCheckInput = {
  rows: readonly ResultRow[];
  columns: readonly string[];
  previousRowsByKey: ReadonlyMap<string, ResultRow>;
  threshold?: number;
};

export type ResultCheck = { ok: boolean; issues: ResultIssue[] };

export const blankRatio = (
  rows: readonly ResultRow[],
  column: string,
): number => {
  if (rows.length === 0) return 0;
  return (
    rows.filter(
      (row) =>
        row[column] === null || row[column] === undefined || row[column] === "",
    ).length / rows.length
  );
};

export const checkResult = (input: ResultCheckInput): ResultCheck => {
  const issues: ResultIssue[] = [];
  const threshold =
    input.threshold ?? (input.previousRowsByKey.size > 0 ? 0.2 : 0.1);
  for (const column of input.columns) {
    if (blankRatio(input.rows, column) > threshold)
      issues.push({ kind: "blank_ratio_over_threshold", column });
  }
  for (const row of input.rows) {
    const rowKey = row.key ?? row.row_key;
    if (typeof rowKey !== "string") continue;
    const previousRow = input.previousRowsByKey.get(rowKey);
    if (
      previousRow !== undefined &&
      JSON.stringify(previousRow) !== JSON.stringify(row)
    ) {
      issues.push({ kind: "value_changed_between_imports", rowKey });
    }
  }
  return { ok: issues.length === 0, issues };
};
