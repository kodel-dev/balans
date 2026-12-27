import { executeWorkerRequest } from "./engine.js";
import type { WorkerRequest, WorkerResponse } from "./protocol.js";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(response: WorkerResponse): void;
};

scope.onmessage = event => scope.postMessage(executeWorkerRequest(event.data));
