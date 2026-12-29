import { describe, expect, it } from "vitest";
import { crc32, createStoredZip } from "./storedZip";

const decoder = new TextDecoder();
const encoder = new TextEncoder();

// Reads the archive back with the ZIP format rules (end record, central
// directory, local headers) so the test asserts what a real unzip would see.
const readStoredZip = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endOffset = bytes.byteLength - 22;
  const entryCount = view.getUint16(endOffset + 10, true);
  let centralOffset = view.getUint32(endOffset + 16, true);
  const entries: { name: string; content: string; method: number }[] = [];
  for (let index = 0; index < entryCount; index += 1) {
    expect(view.getUint32(centralOffset, true)).toBe(0x02014b50);
    const method = view.getUint16(centralOffset + 10, true);
    const size = view.getUint32(centralOffset + 20, true);
    const nameLength = view.getUint16(centralOffset + 28, true);
    const localOffset = view.getUint32(centralOffset + 42, true);
    const name = decoder.decode(
      bytes.subarray(centralOffset + 46, centralOffset + 46 + nameLength),
    );
    expect(view.getUint32(localOffset, true)).toBe(0x04034b50);
    const localNameLength = view.getUint16(localOffset + 26, true);
    const dataStart = localOffset + 30 + localNameLength;
    entries.push({
      name,
      content: decoder.decode(bytes.subarray(dataStart, dataStart + size)),
      method,
    });
    centralOffset += 46 + nameLength;
  }
  return entries;
};

describe("crc32", () => {
  it.each([
    { input: "", expected: 0x00000000 },
    { input: "123456789", expected: 0xcbf43926 },
  ])("computes the CRC-32 of $input", ({ input, expected }) => {
    expect(crc32(encoder.encode(input))).toBe(expected);
  });
});

describe("createStoredZip", () => {
  it.each([
    { name: "no entries", entries: [] },
    {
      name: "one CSV entry",
      entries: [{ name: "users.csv", content: "id,name\n1,Owner\n" }],
    },
    {
      name: "several CSV entries with non-ASCII content",
      entries: [
        { name: "users.csv", content: "id,name\n1,Example Person\n" },
        { name: "audit_logs.csv", content: 'a,b\n"x,y",2\n' },
        { name: "empty.csv", content: "" },
      ],
    },
  ])("round-trips $name without compression", ({ entries }) => {
    const archive = createStoredZip(entries);
    const readBack = readStoredZip(archive);
    expect(readBack.map(({ name, content }) => ({ name, content }))).toEqual(
      entries,
    );
    expect(readBack.every((entry) => entry.method === 0)).toBe(true);
  });
});
