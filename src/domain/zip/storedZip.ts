export type ZipEntry = { name: string; content: string };

const encoder = new TextEncoder();
const localHeaderSignature = 0x04034b50;
const centralHeaderSignature = 0x02014b50;
const endOfCentralDirectorySignature = 0x06054b50;
const versionNeeded = 20;
const utf8NameFlag = 0x0800;
const fixedDosDate = 0x0021;
const localHeaderLength = 30;
const centralHeaderLength = 46;
const endOfCentralDirectoryLength = 22;

export const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1)
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
};

// Writes a ZIP archive whose entries are stored without compression.
export const createStoredZip = (entries: ZipEntry[]): Uint8Array => {
  const parts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = encoder.encode(entry.content);
    const crc = crc32(data);
    const local = new Uint8Array(localHeaderLength + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, localHeaderSignature, true);
    localView.setUint16(4, versionNeeded, true);
    localView.setUint16(6, utf8NameFlag, true);
    localView.setUint16(12, fixedDosDate, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, localHeaderLength);
    parts.push(local, data);

    const central = new Uint8Array(centralHeaderLength + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, centralHeaderSignature, true);
    centralView.setUint16(4, versionNeeded, true);
    centralView.setUint16(6, versionNeeded, true);
    centralView.setUint16(8, utf8NameFlag, true);
    centralView.setUint16(14, fixedDosDate, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, centralHeaderLength);
    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(endOfCentralDirectoryLength);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, endOfCentralDirectorySignature, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);

  const archive = new Uint8Array(offset + centralSize + end.length);
  let position = 0;
  for (const part of [...parts, ...centralParts, end]) {
    archive.set(part, position);
    position += part.length;
  }
  return archive;
};
