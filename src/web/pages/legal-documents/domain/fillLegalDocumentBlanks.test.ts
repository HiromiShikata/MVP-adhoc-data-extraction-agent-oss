import { describe, expect, it } from "vitest";
import { fillLegalDocumentBlanks } from "./fillLegalDocumentBlanks";
import { legalDocumentCodes } from "./LegalDocument";
import {
  externalTransmissionEntries,
  supportedEnvironmentValue,
} from "./legalDocumentBlanks";
import { legalDocumentBlocks } from "./legalDocumentTexts";

const allBlankTokens = (): string[] =>
  legalDocumentCodes.flatMap((code) =>
    legalDocumentBlocks[code].flatMap((block) => {
      const texts =
        block.kind === "table"
          ? block.rows.flatMap((row) => [row.label, row.value])
          : [block.text];
      return texts.flatMap((text) => text.match(/\[[^[\]\n]+\]/g) ?? []);
    }),
  );

describe("legal document blanks", () => {
  it("contains exactly the three approved blanks and no other bracketed text", () => {
    expect([...new Set(allBlankTokens())].sort()).toEqual(
      [
        "[施行日]",
        "[各サービスの動作環境]",
        "[各サービスの外部送信先の一覧]",
      ].sort(),
    );
  });

  it.each([
    {
      name: "effective date in a paragraph",
      code: "termsOfService" as const,
      expectedText: "附則 本規約は，2027年1月5日から施行します。",
    },
    {
      name: "effective date in the privacy policy",
      code: "privacyPolicy" as const,
      expectedText: "附則 本ポリシーは，2027年1月5日から施行します。",
    },
    {
      name: "supported environment value in the table",
      code: "commercialTransactionDisclosure" as const,
      expectedText: supportedEnvironmentValue,
    },
  ])("fills the $name", ({ code, expectedText }) => {
    const filled = fillLegalDocumentBlanks(
      legalDocumentBlocks[code],
      "2027年1月5日",
    );
    const strings = filled.flatMap((block) => {
      if (block.kind === "table") return block.rows.map((row) => row.value);
      if (block.kind === "paragraph")
        return [
          block.parts
            .map((part) =>
              part.kind === "text" ? part.text : part.items.join(""),
            )
            .join(""),
        ];
      return [block.text];
    });
    expect(strings).toContain(expectedText);
    expect(strings.join("\n")).not.toMatch(
      /\[施行日\]|\[各サービスの動作環境\]/,
    );
  });

  it("expands the external transmission blank into the two approved entries", () => {
    const filled = fillLegalDocumentBlanks(
      legalDocumentBlocks.privacyPolicy,
      "2027年1月5日",
    );
    const lists = filled.flatMap((block) =>
      block.kind === "paragraph"
        ? block.parts.flatMap((part) =>
            part.kind === "list" ? [part.items] : [],
          )
        : [],
    );
    expect(lists).toEqual([externalTransmissionEntries]);
  });
});
