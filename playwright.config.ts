import { defineConfig } from "@playwright/test";

const disabledSpecs = /-disabled\.spec\.ts$/;
const baselineSpec = /slice1\.spec\.ts$/;
const aiQuestionSpec = /ai-question\.spec\.ts$/;
const realAiSpec = /ai-question-real\.spec\.ts$/;
const storybookSpec = /ui-layout\.spec\.ts$/;
const legalDocumentsFlagsOffSpec = /legal-documents-flags-off\.spec\.ts$/;

export default defineConfig({
  testDir: "./e2e",
  timeout: 180_000,
  expect: {
    timeout: 3_000,
  },
  use: {
    baseURL: process.env.E2E_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "flags-on",
      outputDir: "test-results/flags-on",
      testIgnore: [
        disabledSpecs,
        realAiSpec,
        storybookSpec,
        legalDocumentsFlagsOffSpec,
      ],
    },
    {
      name: "flags-off",
      outputDir: "test-results/flags-off",
      testMatch: [
        disabledSpecs,
        baselineSpec,
        aiQuestionSpec,
        legalDocumentsFlagsOffSpec,
      ],
      testIgnore: [realAiSpec, storybookSpec],
    },
    {
      name: "real-ai",
      outputDir: "test-results/real-ai",
      testMatch: [realAiSpec],
    },
    {
      name: "storybook",
      outputDir: "test-results/storybook",
      testMatch: [storybookSpec],
    },
  ],
});
