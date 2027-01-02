import {
  type FilledLegalDocumentBlock,
  fillLegalDocumentBlanks,
} from "./fillLegalDocumentBlanks";
import { formatLegalEffectiveDate } from "./formatLegalEffectiveDate";
import type { LegalDocumentCode } from "./LegalDocument";
import { legalDocumentBlocks } from "./legalDocumentTexts";

export type LegalDocumentViewState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "ready"; blocks: readonly FilledLegalDocumentBlock[] };

export const legalDocumentViewStateFor = (
  code: LegalDocumentCode | null,
  effectiveDate:
    | { kind: "loading" }
    | { kind: "loaded"; isoDate: string | null },
): LegalDocumentViewState => {
  if (effectiveDate.kind === "loading") return { kind: "loading" };
  if (code === null || effectiveDate.isoDate === null)
    return { kind: "unavailable" };
  const effectiveDateText = formatLegalEffectiveDate(effectiveDate.isoDate);
  if (effectiveDateText === null) return { kind: "unavailable" };
  return {
    kind: "ready",
    blocks: fillLegalDocumentBlanks(
      legalDocumentBlocks[code],
      effectiveDateText,
    ),
  };
};
