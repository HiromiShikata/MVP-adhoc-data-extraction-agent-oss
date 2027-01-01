import { test } from "@playwright/test";
import { runAiQuestionJourney } from "./support/ai-question-journey";

// Runs in CI (flags-on) against the local stack, whose AI binding returns fixed answers.
test("SuperAdmin to Owner asks questions answered by the AI model", async ({
  page,
}) => {
  await runAiQuestionJourney(page);
});
