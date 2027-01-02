import { useEffect, useState } from "react";
import { api } from "../../../../api";

export type LegalEffectiveDateLoad =
  { kind: "loading" } | { kind: "loaded"; isoDate: string | null };

export const useLegalEffectiveDate = (): LegalEffectiveDateLoad => {
  const [load, setLoad] = useState<LegalEffectiveDateLoad>({ kind: "loading" });
  useEffect(() => {
    api<{ effectiveDate: string | null }>("/legal-documents/effective-date")
      .then((response) =>
        setLoad({ kind: "loaded", isoDate: response.effectiveDate }),
      )
      .catch(() => setLoad({ kind: "loaded", isoDate: null }));
  }, []);
  return load;
};
