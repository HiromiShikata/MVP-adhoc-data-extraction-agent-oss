import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { legalDocumentViewStateFor } from "../../domain/legalDocumentViewState";
import { LegalDocumentView } from "./LegalDocumentView";

describe("LegalDocumentView", () => {
  it.each([
    {
      name: "loading",
      state: { kind: "loading" as const },
      contains: "読み込み中",
    },
    {
      name: "unavailable while the setting is empty",
      state: legalDocumentViewStateFor("privacyPolicy", {
        kind: "loaded",
        isoDate: null,
      }),
      contains: "このページは公開されていません。",
    },
    {
      name: "ready privacy policy with the external transmission entries",
      state: legalDocumentViewStateFor("privacyPolicy", {
        kind: "loaded",
        isoDate: "2027-01-05",
      }),
      contains: "Stripe: 支払いと契約の管理の画面に移ったときに",
    },
  ])("renders $name", ({ state, contains }) => {
    expect(renderToStaticMarkup(<LegalDocumentView state={state} />)).toContain(
      contains,
    );
  });
});
