import worker from "../../src/worker/index";
import { fakeWorkersAi } from "./fake-workers-ai";

type Environment = Parameters<typeof worker.fetch>[1];

export default {
  scheduled: worker.scheduled,
  fetch(request: Request, environment: Environment, context: ExecutionContext) {
    return worker.fetch(
      request,
      {
        ...environment,
        AI: fakeWorkersAi as unknown as Environment["AI"],
      },
      context,
    );
  },
};
