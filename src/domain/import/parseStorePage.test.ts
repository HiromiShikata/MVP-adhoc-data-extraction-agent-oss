import { describe, expect, it } from "vitest";
import { parseStorePage } from "./parseStorePage";

describe("store page parsing", () => {
  it("extracts the first ExerciseGym JSON-LD record", () => {
    const html = `
      <script type="application/ld+json">{"@type":"Organization","name":"Other"}</script>
      <script type="application/ld+json">
        {"@type":"ExerciseGym","name":"Store A","telephone":"000-0000-0000","address":{"postalCode":"000-0000","addressRegion":"Example Prefecture","addressLocality":"Example City","streetAddress":"1-2-3 Example"}}
      </script>
    `;

    expect(
      parseStorePage(html, "https://www.example-brand.test/store-a/"),
    ).toEqual({
      rowKey: "store-a",
      fields: {
        store_name: "Store A",
        telephone: "000-0000-0000",
        postal_code: "000-0000",
        prefecture: "Example Prefecture",
        city: "Example City",
        street_address: "1-2-3 Example",
      },
    });
  });

  it("throws when ExerciseGym JSON-LD is missing", () => {
    const cases = [
      '<html><script type="application/ld+json">{"@type":"Organization"}</script></html>',
      "<html><body>No structured data</body></html>",
    ];

    for (const html of cases) {
      expect(() =>
        parseStorePage(html, "https://example.com/store/"),
      ).toThrowError(/ExerciseGym/);
    }
  });
});
