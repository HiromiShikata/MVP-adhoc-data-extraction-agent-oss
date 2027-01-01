import { test } from "@playwright/test";
import { runAiQuestionJourney } from "./support/ai-question-journey";

// Calls the real AI model. Not run in CI. Run by hand against a deployed environment:
// npm run e2e:real-ai (with E2E_BASE_URL and the E2E_* variables set).
test("SuperAdmin to Owner asks questions answered by the real AI model", async ({
  page,
}) => {
  await runAiQuestionJourney(page);
});
