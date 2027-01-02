import type { LegalDocumentCode } from "../../domain/LegalDocument";
import { legalDocumentPathFor } from "../../domain/legalDocumentPath";

const linkLabels: Record<LegalDocumentCode, string> = {
  termsOfService: "利用規約",
  privacyPolicy: "プライバシーポリシー",
  commercialTransactionDisclosure: "特定商取引法に基づく表示",
};

export const LegalDocumentLinks = () => (
  <nav className="legal-links" aria-label="規約">
    {(Object.keys(linkLabels) as LegalDocumentCode[]).map((code) => (
      <a key={code} href={legalDocumentPathFor(code)}>
        {linkLabels[code]}
      </a>
    ))}
  </nav>
);
