const isoDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/;

export const legalEffectiveDateOrNull = (
  configuredValue: string | undefined,
): string | null => {
  if (configuredValue === undefined) return null;
  const match = isoDatePattern.exec(configuredValue);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  const isRealDate =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  return isRealDate ? configuredValue : null;
};
