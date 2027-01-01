import { describe, expect, it } from "vitest";
import { parseWebPage } from "./parseWebPage";

const jsonLd = (value: unknown): string =>
  `<script type="application/ld+json">${JSON.stringify(value)}</script>`;

describe("parseWebPage on generic JSON-LD", () => {
  it("yields one row per JSON-LD object regardless of @type", () => {
    const cases = [
      {
        html: `<html>${jsonLd({ "@type": "Product", name: "P1" })}${jsonLd({ "@type": "Event", name: "E1" })}</html>`,
        names: ["P1", "E1"],
      },
      {
        html: `<html>${jsonLd({
          "@graph": [
            { "@type": "Organization", name: "O" },
            { "@type": "Place", name: "Pl" },
          ],
        })}</html>`,
        names: ["O", "Pl"],
      },
      {
        html: `<html>${jsonLd({ "@type": "Organization" })}</html>`,
        names: [undefined],
      },
    ];
    for (const testCase of cases) {
      const rows = parseWebPage(testCase.html, "https://example.com/x/page");
      expect(rows.map((row) => row.fields.name)).toEqual(testCase.names);
    }
  });

  it("flattens nested objects into dot-separated keys", () => {
    const rows = parseWebPage(
      `<html>${jsonLd({
        "@type": "Store",
        name: "S",
        address: { addressLocality: "Example City", postalCode: "600-0001" },
      })}</html>`,
      "https://example.com/x/page",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.fields).toMatchObject({
      name: "S",
      "address.addressLocality": "Example City",
      "address.postalCode": "600-0001",
    });
  });
});

describe("parseWebPage on HTML tables", () => {
  it("yields one row per data row, with the header row as field names", () => {
    const html = `<html><table>
      <thead><tr><th>store_name</th><th>city</th></tr></thead>
      <tbody>
        <tr><td>A</td><td>X</td></tr>
        <tr><td>B</td><td>Y</td></tr>
      </tbody>
    </table></html>`;
    const rows = parseWebPage(html, "https://example.com/x/page");
    expect(rows.map((row) => row.fields)).toEqual([
      { store_name: "A", city: "X" },
      { store_name: "B", city: "Y" },
    ]);
  });

  it("yields the data rows of every table on the page", () => {
    const html = `<html>
      <table><tr><th>a</th></tr><tr><td>1</td></tr><tr><td>2</td></tr></table>
      <table><tr><th>b</th><th>c</th></tr><tr><td>3</td><td>4</td></tr></table>
    </html>`;
    const rows = parseWebPage(html, "https://example.com/x/page");
    expect(rows.map((row) => row.fields)).toEqual([
      { a: "1" },
      { a: "2" },
      { b: "3", c: "4" },
    ]);
  });
});

describe("parseWebPage on pages without structured rows", () => {
  it("yields an empty array", () => {
    const cases = [
      "",
      "<html><body>No structured data</body></html>",
      "<html><table><tr><th>a</th><th>b</th></tr></table></html>",
    ];
    for (const html of cases) {
      expect(parseWebPage(html, "https://example.com/x/page"), html).toEqual(
        [],
      );
    }
  });
});

describe("parseWebPage row keys across pages", () => {
  it("gives generic table rows from different page URLs no shared rowKey", () => {
    const table = (cells: string[]): string =>
      `<html><table><thead><tr><th>store_name</th></tr></thead><tbody>${cells
        .map((cell) => `<tr><td>${cell}</td></tr>`)
        .join("")}</tbody></table></html>`;
    const cases = [
      {
        pages: [
          { url: "https://example.com/x/page-one", html: table(["A"]) },
          { url: "https://example.com/y/page-two", html: table(["B"]) },
        ],
        expectedRowCount: 2,
      },
      {
        pages: [
          { url: "https://example.com/x/shop", html: table(["A", "B"]) },
          { url: "https://example.com/x/shop?page=2", html: table(["C", "D"]) },
        ],
        expectedRowCount: 4,
      },
    ];
    for (const testCase of cases) {
      const rowKeys = testCase.pages
        .flatMap((page) => parseWebPage(page.html, page.url))
        .map((row) => row.rowKey);
      expect(
        rowKeys,
        JSON.stringify(testCase.pages.map((p) => p.url)),
      ).toHaveLength(testCase.expectedRowCount);
      expect(new Set(rowKeys).size).toBe(rowKeys.length);
    }
  });
});
