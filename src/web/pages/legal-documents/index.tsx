import { useParams } from "react-router-dom";
import { LegalDocumentView } from "./adapter/presentation/LegalDocumentView";
import { useLegalEffectiveDate } from "./adapter/repository/useLegalEffectiveDate";
import { legalDocumentCodeFromPathSegment } from "./domain/legalDocumentPath";
import { legalDocumentViewStateFor } from "./domain/legalDocumentViewState";

export const LegalDocumentPage = () => {
  const params = useParams();
  const effectiveDate = useLegalEffectiveDate();
  const code = legalDocumentCodeFromPathSegment(params.document ?? "");
  return (
    <LegalDocumentView state={legalDocumentViewStateFor(code, effectiveDate)} />
  );
};
