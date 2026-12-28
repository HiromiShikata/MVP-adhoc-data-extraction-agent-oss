CREATE TABLE operator_error_records (id TEXT PRIMARY KEY, occurred_at TEXT NOT NULL, category TEXT NOT NULL, detail TEXT NOT NULL, summarized_at TEXT);
CREATE INDEX operator_error_records_summarized_at ON operator_error_records (summarized_at);
