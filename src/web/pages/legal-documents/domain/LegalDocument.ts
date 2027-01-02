export const legalDocumentCodes = [
  "termsOfService",
  "privacyPolicy",
  "commercialTransactionDisclosure",
] as const;

export type LegalDocumentCode = (typeof legalDocumentCodes)[number];

export type LegalDocumentBlock =
  | { kind: "title" | "heading" | "paragraph"; text: string }
  | { kind: "table"; rows: readonly { label: string; value: string }[] };
