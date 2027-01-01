import { describe, expect, it } from "vitest";
import { parseWebPage } from "./parseWebPage";

describe("parseWebPage keeps the legacy store-page rows", () => {
  it("returns the ExerciseGym record as the only row, with the legacy keys", () => {
    const html = `
      <script type="application/ld+json">{"@type":"Organization","name":"Other"}</script>
      <script type="application/ld+json">
        {"@type":"ExerciseGym","name":"Fixture Store E","telephone":"000-0000-0004","address":{"postalCode":"000-0004","addressRegion":"Example Prefecture","addressLocality":"Example City","streetAddress":"1-2-3 Example"}}
      </script>
    `;

    expect(
      parseWebPage(html, "https://www.example-brand.test/store-e/"),
    ).toEqual([
      {
        rowKey: "store-e",
        fields: {
          store_name: "Fixture Store E",
          telephone: "000-0000-0004",
          postal_code: "000-0004",
          prefecture: "Example Prefecture",
          city: "Example City",
          street_address: "1-2-3 Example",
        },
      },
    ]);
  });
});
