import type { LegalDocumentCode } from "./LegalDocument";

const pathSegmentByCode: Record<LegalDocumentCode, string> = {
  termsOfService: "terms",
  privacyPolicy: "privacy",
  commercialTransactionDisclosure: "commercial-transactions",
};

export const legalDocumentPathFor = (code: LegalDocumentCode): string =>
  `/legal/${pathSegmentByCode[code]}`;

export const legalDocumentCodeFromPathSegment = (
  segment: string,
): LegalDocumentCode | null => {
  for (const code of Object.keys(pathSegmentByCode) as LegalDocumentCode[])
    if (pathSegmentByCode[code] === segment) return code;
  return null;
};
