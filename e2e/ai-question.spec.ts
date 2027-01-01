import { test } from "@playwright/test";
import { runAiQuestionJourney } from "./support/ai-question-journey";

test("SuperAdmin to Owner asks questions answered by the AI model", async ({
  page,
}) => {
  await runAiQuestionJourney(page);
});
