export type TenantSummary = {
  id: string;
  name: string;
  suspended: boolean;
};

export type DataSourceSummary = {
  id: string;
  name: string;
  urls?: string[];
  sourceUrl: string;
  stopped: boolean;
};

export type QuestionSummary = {
  id: string;
  text: string;
  status: string;
};

export type ImportedRow = Record<string, string | number | null>;
export type SourceImport = {
  id: string;
  executedAt: string;
  rowCount: number;
};

export type SourceDetail = {
  source: DataSourceSummary;
  imports: SourceImport[];
  rows: ImportedRow[];
};

export type Answer = {
  columns: string[];
  rows: ImportedRow[];
  definitions: string[] | string;
  sqlText: string;
  citations: {
    dataSourceName: string;
    importId: string;
    executedAt: string;
  }[];
};

export type QuestionDetail = {
  question: QuestionSummary;
  answer: Answer | null;
};

export type Term = { id: string; name: string; definition: string };
export type Rule = { id: string; description: string };
export type SpotRequest = {
  id: string;
  questionId: string;
  reason: string;
  status: string;
  createdAt: string;
  questionText?: string;
  text?: string;
};
