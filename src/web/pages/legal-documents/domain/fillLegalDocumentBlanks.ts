import type { LegalDocumentBlock } from "./LegalDocument";
import {
  effectiveDateBlank,
  externalTransmissionBlank,
  externalTransmissionEntries,
  supportedEnvironmentBlank,
  supportedEnvironmentValue,
} from "./legalDocumentBlanks";

export type FilledLegalDocumentPart =
  { kind: "text"; text: string } | { kind: "list"; items: readonly string[] };

export type FilledLegalDocumentBlock =
  | { kind: "title" | "heading"; text: string }
  | { kind: "paragraph"; parts: readonly FilledLegalDocumentPart[] }
  | {
      kind: "table";
      rows: readonly { label: string; value: string }[];
    };

const blankPattern = new RegExp(
  `(${[effectiveDateBlank, externalTransmissionBlank].map(escapeRegExp).join("|")})`,
);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const partsOf = (
  text: string,
  effectiveDateText: string,
): FilledLegalDocumentPart[] => {
  const parts: FilledLegalDocumentPart[] = [];
  for (const piece of text.split(blankPattern)) {
    if (piece === "") continue;
    if (piece === effectiveDateBlank)
      parts.push({ kind: "text", text: effectiveDateText });
    else if (piece === externalTransmissionBlank)
      parts.push({ kind: "list", items: externalTransmissionEntries });
    else parts.push({ kind: "text", text: piece });
  }
  return parts;
};

export const fillLegalDocumentBlanks = (
  blocks: readonly LegalDocumentBlock[],
  effectiveDateText: string,
): FilledLegalDocumentBlock[] =>
  blocks.map((block): FilledLegalDocumentBlock => {
    if (block.kind === "table")
      return {
        kind: "table",
        rows: block.rows.map((row) => ({
          label: row.label,
          value: row.value
            .split(supportedEnvironmentBlank)
            .join(supportedEnvironmentValue)
            .split(effectiveDateBlank)
            .join(effectiveDateText),
        })),
      };
    if (block.kind === "paragraph")
      return {
        kind: "paragraph",
        parts: partsOf(block.text, effectiveDateText),
      };
    return {
      kind: block.kind,
      text: block.text.split(effectiveDateBlank).join(effectiveDateText),
    };
  });
