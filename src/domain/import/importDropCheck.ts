export const isSuspiciousDrop = (
  previousRowCount: number,
  currentRowCount: number,
): boolean => previousRowCount > 0 && currentRowCount * 2 < previousRowCount;
