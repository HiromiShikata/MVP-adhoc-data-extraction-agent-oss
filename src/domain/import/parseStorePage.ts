export type StorePage = {
  rowKey: string;
  fields: Record<string, string>;
};

export const parseExerciseGymRow = (
  html: string,
  pageUrl: string,
): StorePage | null => {
  const records = [
    ...html.matchAll(
      /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  const record = records
    .map((match) => {
      const json = match[1];
      if (json === undefined) return null;
      try {
        return JSON.parse(json) as Record<string, unknown>;
      } catch {
        return null;
      }
    })
    .find((value) => value?.["@type"] === "ExerciseGym");
  if (!record) return null;
  const address = (record.address ?? {}) as Record<string, unknown>;
  const path = new URL(pageUrl).pathname.replace(/\/$/, "");
  const rowKey = path.split("/").at(-1) ?? "";
  const feeMatch = html.match(
    /(?:月額料金|月会費)[\s\S]{0,300}?(?:&yen;|¥|円)?\s*([0-9]{1,3}(?:,[0-9]{3})*)\s*円?/,
  );
  const fields: Record<string, string> = {
    store_name: String(record.name ?? ""),
    telephone: String(record.telephone ?? ""),
    postal_code: String(address.postalCode ?? ""),
    prefecture: String(address.addressRegion ?? ""),
    city: String(address.addressLocality ?? ""),
    street_address: String(address.streetAddress ?? ""),
  };
  if (feeMatch?.[1]) fields.monthly_fee = feeMatch[1].replaceAll(",", "");
  if (feeMatch?.[1]) fields.source_url = pageUrl;
  return {
    rowKey,
    fields,
  };
};

export const parseStorePage = (html: string, pageUrl: string): StorePage => {
  const row = parseExerciseGymRow(html, pageUrl);
  if (!row) throw new Error("ExerciseGym JSON-LD is missing");
  return row;
};
