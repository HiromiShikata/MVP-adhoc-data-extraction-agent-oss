export const TENANT_DATA_RETENTION_DAYS = 90;
const millisecondsPerDay = 86400000;

export const tenantDataPhaseAt = (
  contractEndedAt: string | null,
  nowIso: string,
): "contract" | "retention" | "deletable" => {
  const nowMilliseconds = Date.parse(nowIso);
  if (Number.isNaN(nowMilliseconds))
    throw new Error(`Unparsable current time: ${nowIso}`);
  if (contractEndedAt == null) return "contract";
  const contractEndedMilliseconds = Date.parse(contractEndedAt);
  if (Number.isNaN(contractEndedMilliseconds))
    throw new Error(`Unparsable contract end: ${contractEndedAt}`);
  const elapsedMilliseconds = nowMilliseconds - contractEndedMilliseconds;
  if (elapsedMilliseconds < 0) return "contract";
  if (elapsedMilliseconds <= TENANT_DATA_RETENTION_DAYS * millisecondsPerDay)
    return "retention";
  return "deletable";
};
