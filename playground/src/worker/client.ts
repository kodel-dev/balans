import { transportError } from "./protocol.js";
import type { WorkerCommand, WorkerRequest, WorkerResponse } from "./protocol.js";

export interface WorkerPort {
  postMessage(request: WorkerRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
}

export type WorkerFactory = () => WorkerPort;
export type OnResponse = (response: WorkerResponse, durationMs: number) => void;

interface Pending {
  request: WorkerRequest;
  startedAt: number;
  receive: OnResponse;
}

export class WorkerClient {
  private worker: WorkerPort | null = null;
  private pending: Pending | null = null;
  private requestId = 0;

  constructor(
    private readonly createWorker: WorkerFactory = () =>
      new Worker(new URL("./sim.worker.ts", import.meta.url), { type: "module" }),
    private readonly now: () => number = () => performance.now(),
  ) {}

  private spawn(): WorkerPort {
    if (this.worker) return this.worker;
    const worker = this.createWorker();
    this.worker = worker;
    worker.onmessage = event => {
      const pending = this.pending;
      if (worker !== this.worker || !pending ||
        event.data.requestId !== pending.request.requestId ||
        event.data.requestType !== pending.request.type) return;
      this.pending = null;
      pending.receive(event.data, this.now() - pending.startedAt);
    };
    worker.onerror = event => {
      event.preventDefault();
      this.fail(worker);
    };
    worker.onmessageerror = () => this.fail(worker);
    return worker;
  }

  private fail(worker: WorkerPort): void {
    if (worker !== this.worker) return;
    const pending = this.pending;
    this.pending = null;
    this.stopWorker();
    if (pending) pending.receive(transportError(pending.request), this.now() - pending.startedAt);
  }

  private stopWorker(): void {
    const worker = this.worker;
    this.worker = null;
    if (!worker) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
  }

  submit(command: WorkerCommand, receive: OnResponse): number {
    // New work supersedes pending work rather than queuing behind a heavy run.
    if (this.pending) this.cancel();
    const request: WorkerRequest = { ...command, requestId: ++this.requestId };
    const startedAt = this.now();
    this.pending = { request, startedAt, receive };
    try {
      this.spawn().postMessage(request);
    } catch {
      const pending = this.pending;
      this.pending = null;
      this.stopWorker();
      if (pending) receive(transportError(request, "Unable to start the browser worker. Try again."), this.now() - startedAt);
    }
    return request.requestId;
  }

  cancel(): void {
    const active = this.pending !== null;
    this.pending = null;
    if (!active) return;
    this.stopWorker();
    try { this.spawn(); } catch { /* The next submit retries worker creation. */ }
  }

  dispose(): void {
    this.pending = null;
    this.stopWorker();
  }
}
