// Entry point of the local e2e stacks only. run-flags.mjs writes it into
// wrangler.e2e.toml as `main`. It runs the real Worker with the AI binding
// replaced by fixed answers. wrangler.toml keeps the real entry and binding.
import worker from "../../src/worker/index";
import { fakeWorkersAi } from "./fake-workers-ai";

type Environment = Parameters<typeof worker.fetch>[1];

export default {
  scheduled: worker.scheduled,
  fetch(request: Request, environment: Environment) {
    return worker.fetch(request, {
      ...environment,
      AI: fakeWorkersAi as unknown as Environment["AI"],
    });
  },
};
