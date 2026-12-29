import { describe, expect, it } from "vitest";
import { passwordResetMailMessage } from "./passwordResetMailMessage";

describe("passwordResetMailMessage", () => {
  it("AC-8: contains sender, recipient, subject, one-line link, expiry and safety guidance", () => {
    const message = passwordResetMailMessage({
      from: "no-reply@example.test",
      to: "member@example.test",
      baseUrl: "https://app.example.test",
      rawToken: "raw-token-value",
    });
    expect(message).toMatchObject({
      from: "no-reply@example.test",
      to: "member@example.test",
      subject: "パスワードの再設定",
    });
    expect(message.textBody).toContain(
      "https://app.example.test/password/reset/new?token=raw-token-value",
    );
    expect(
      message.textBody.match(
        /https:\/\/app\.example\.test\/password\/reset\/new\?token=raw-token-value/g,
      ),
    ).toHaveLength(1);
    expect(message.textBody).toContain("60 分で無効になる");
    expect(message.textBody).toContain(
      "心当たりがなければ何もしないでください",
    );
  });
});
