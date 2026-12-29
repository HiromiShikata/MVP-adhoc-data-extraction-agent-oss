import { describe, expect, it } from "vitest";
import { checkSourceUrl } from "./SourceUrl";

describe("checkSourceUrl", () => {
  it("accepts public https URLs and returns them normalized", () => {
    const cases = [
      "https://www.example.com/a",
      "https://example.org/stores/tokyo",
      "https://www.example-brand.test/store-a/",
      "https://126.255.255.255/",
      "https://11.0.0.1/",
      "https://172.15.255.255/",
      "https://172.32.0.1/",
      "https://192.169.0.1/",
      "https://169.253.0.1/",
    ];
    for (const url of cases) {
      expect(checkSourceUrl(url), url).toEqual({ ok: true, url });
    }
  });

  it("rejects non-https schemes, credentials, internal addresses and non-URL strings", () => {
    const cases = [
      "http://www.example.com/a",
      "ftp://www.example.com/a",
      "file:///etc/passwd",
      "https://user:secret@www.example.com/a",
      "https://localhost/",
      "https://api.localhost/",
      "https://127.0.0.1/",
      "https://127.255.255.254/",
      "https://0.0.0.0/",
      "https://10.0.0.1/",
      "https://10.255.255.255/",
      "https://172.16.0.1/",
      "https://172.31.255.255/",
      "https://192.168.0.1/",
      "https://169.254.0.1/",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::1]/",
      "https://[::]/",
      "https://[fc00::1]/",
      "https://[fd12:3456::1]/",
      "https://[fe80::1]/",
      "https://[::ffff:127.0.0.1]/",
      "https://[::ffff:10.0.0.1]/",
      "not a url",
      "",
    ];
    for (const value of cases) {
      expect(checkSourceUrl(value).ok, value).toBe(false);
    }
  });
});
