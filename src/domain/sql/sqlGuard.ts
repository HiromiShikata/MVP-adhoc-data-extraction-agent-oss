export type SqlGuardResult =
  { ok: true; sql: string } | { ok: false; reason: string };

type SqlToken =
  | { kind: "word"; value: string }
  | { kind: "string"; value: string }
  | { kind: "quotedIdentifier"; value: string }
  | { kind: "symbol"; value: string };

const tokenizeSql = (sql: string): SqlToken[] | null => {
  const tokens: SqlToken[] = [];
  let position = 0;
  while (position < sql.length) {
    const character = sql[position] ?? "";
    if (/\s/.test(character)) {
      position += 1;
      continue;
    }
    if (
      character === "'" ||
      character === '"' ||
      character === "`" ||
      character === "["
    ) {
      const quote = character === "[" ? "]" : character;
      const kind = character === "'" ? "string" : "quotedIdentifier";
      let value = "";
      position += 1;
      let closed = false;
      while (position < sql.length) {
        if (sql[position] === quote) {
          if (sql[position + 1] === quote) {
            value += quote;
            position += 2;
            continue;
          }
          position += 1;
          closed = true;
          break;
        }
        value += sql[position];
        position += 1;
      }
      if (!closed) return null;
      tokens.push({ kind, value });
      continue;
    }
    if (character === "-" && sql[position + 1] === "-") return null;
    if (character === "/" && sql[position + 1] === "*") return null;
    const word = sql.slice(position).match(/^[a-z_][a-z0-9_$]*/i);
    if (word) {
      tokens.push({ kind: "word", value: word[0].toLowerCase() });
      position += word[0].length;
      continue;
    }
    if (character === ";") return null;
    tokens.push({ kind: "symbol", value: character });
    position += 1;
  }
  return tokens;
};

const isWord = (token: SqlToken | undefined, value?: string) =>
  token?.kind === "word" && (value === undefined || token.value === value);

const migrationTableNames = new Set([
  "account_invitations",
  "ai_usage",
  "ai_cap_notices",
  "answers",
  "audit_logs",
  "citations",
  "data_imports",
  "data_sources",
  "operator_error_records",
  "questions",
  "role_permissions",
  "roles",
  "rules",
  "sessions",
  "spot_support_requests",
  "sso_login_attempts",
  "tenant_identity_providers",
  "tenants",
  "terms",
  "two_factor_challenges",
  "two_factor_lockouts",
  "two_factor_recovery_codes",
  "user_roles",
  "user_totp_secrets",
  "users",
]);

const guardTableReferences = (tokens: SqlToken[]): boolean => {
  const cteNames = new Set<string>();
  for (let index = 0; index < tokens.length; index += 1) {
    if (!isWord(tokens[index], "with")) continue;
    let cursor = index + 1;
    if (isWord(tokens[cursor], "recursive")) cursor += 1;
    while (cursor < tokens.length && isWord(tokens[cursor])) {
      const name = tokens[cursor]?.value ?? "";
      if (name === "imported_rows") return false;
      cteNames.add(name);
      cursor += 1;
      if (tokens[cursor]?.value === "(") {
        let columnDepth = 1;
        cursor += 1;
        while (cursor < tokens.length && columnDepth > 0) {
          if (tokens[cursor]?.value === "(") columnDepth += 1;
          if (tokens[cursor]?.value === ")") columnDepth -= 1;
          cursor += 1;
        }
      }
      if (!isWord(tokens[cursor], "as")) break;
      cursor += 1;
      if (tokens[cursor]?.value !== "(") break;
      break;
    }
  }
  let fromList = false;
  let fromDepth = 0;
  let expectTable = false;
  let depth = 0;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    if (token.value === "(") depth += 1;
    if (token.value === ")") depth -= 1;
    if (isWord(token, "from") || isWord(token, "join")) {
      fromList = true;
      expectTable = true;
      fromDepth = depth;
      continue;
    }
    if (!fromList || depth < fromDepth) continue;
    if (token.value === "," && depth === fromDepth) {
      expectTable = true;
      continue;
    }
    if (token.kind !== "word") continue;
    if (
      [
        "where",
        "group",
        "order",
        "limit",
        "having",
        "union",
        "except",
        "intersect",
        "on",
      ].includes(token.value)
    ) {
      fromList = false;
      continue;
    }
    if (!expectTable) continue;
    if (tokens[index + 1]?.value === ".") return false;
    if (token.value !== "imported_rows" && !cteNames.has(token.value))
      return false;
    expectTable = false;
  }
  return true;
};

export const guardSelectSql = (sql: string): SqlGuardResult => {
  const trimmedSql = sql.trim();
  if (trimmedSql.length === 0) return { ok: false, reason: "SQL is empty" };
  const tokens = tokenizeSql(trimmedSql);
  if (!tokens)
    return {
      ok: false,
      reason: "SQL comments and multiple statements are not allowed",
    };
  if (tokens.some((token) => token.kind === "quotedIdentifier"))
    return { ok: false, reason: "Quoted identifiers are not allowed" };
  if (!isWord(tokens[0], "select") && !isWord(tokens[0], "with"))
    return { ok: false, reason: "Only SELECT SQL is allowed" };
  if (!tokens.some((token) => isWord(token, "imported_rows")))
    return { ok: false, reason: "Only imported_rows is allowed" };
  if (
    tokens.some(
      (token, index) =>
        isWord(token, "imported_rows") && isWord(tokens[index - 1], "in"),
    )
  )
    return { ok: false, reason: "Only imported_rows is allowed" };
  if (
    tokens.some(
      (token) => token.kind === "word" && migrationTableNames.has(token.value),
    )
  )
    return { ok: false, reason: "Only imported_rows is allowed" };
  if (
    tokens.some(
      (token) =>
        token.kind === "word" &&
        (token.value.startsWith("sqlite_") ||
          token.value.startsWith("pragma_")),
    )
  )
    return { ok: false, reason: "SQLite internals are not allowed" };
  if (!guardTableReferences(tokens))
    return { ok: false, reason: "Only imported_rows is allowed" };
  const limitedSql = isWord(tokens[0], "with")
    ? `SELECT * FROM (${trimmedSql}) LIMIT 10001`
    : `${trimmedSql} LIMIT 10001`;
  return { ok: true, sql: limitedSql };
};
