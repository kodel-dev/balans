import { describe, expect, test } from "vitest";
import { WorkerClient } from "../src/worker/client.js";
import type { WorkerPort } from "../src/worker/client.js";
import type { WorkerRequest, WorkerResponse } from "../src/worker/protocol.js";
import { executeWorkerRequest } from "../src/worker/engine.js";

class FakeWorker implements WorkerPort {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  requests: WorkerRequest[] = [];
  terminated = false;
  postMessage(request: WorkerRequest) { this.requests.push(request); }
  terminate() { this.terminated = true; }
  respond(request: WorkerRequest) { this.onmessage?.({data:executeWorkerRequest(request)} as MessageEvent<WorkerResponse>); }
}

function setup() {
  const workers: FakeWorker[]=[];
  let time=10;
  const results: Array<{response:WorkerResponse;duration:number}>=[];
  const client=new WorkerClient(()=>{const worker=new FakeWorker();workers.push(worker);return worker;},()=>time);
  const receive=(response:WorkerResponse,duration:number)=>results.push({response,duration});
  const advance=()=>{time+=25;};
  return {workers,client,results,receive,advance};
}

describe("worker manager", () => {
  test("requests increment and worker can be reused after completion", () => {
    const {workers,client,results,receive,advance}=setup();
    expect(client.submit({type:"check",source:"resource gold = 1"},receive)).toBe(1);
    const worker=workers[0]!;
    advance();
    worker.respond(worker.requests[0]!);
    expect(results[0]).toMatchObject({response:{requestId:1,ok:true},duration:25});
    expect(client.submit({type:"check",source:"resource x = 1"},receive)).toBe(2);
    expect(workers).toHaveLength(1);
    worker.respond(worker.requests[1]!);
    expect(results).toHaveLength(2);
    client.dispose();
    expect(worker.terminated).toBe(true);
  });

  test("cancel terminates active worker, spawns fresh one and ignores old result", () => {
    const {workers,client,results,receive}=setup();
    client.submit({type:"run",source:"simulate 1 tick",maxWorkBudget:100},receive);
    const old=workers[0]!;
    const callback=old.onmessage;
    client.cancel();
    expect(old.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    callback?.({data:executeWorkerRequest(old.requests[0]!)} as MessageEvent<WorkerResponse>);
    expect(results).toHaveLength(0);
    expect(client.submit({type:"check",source:"resource x = 1"},receive)).toBe(2);
    workers[1]!.respond(workers[1]!.requests[0]!);
    expect(results).toHaveLength(1);
    expect(results[0]?.response.requestId).toBe(2);
  });

  test("superseding a pending run ignores mismatched request IDs even from new worker", () => {
    const {workers,client,results,receive}=setup();
    client.submit({type:"run",source:"simulate 1 tick",maxWorkBudget:100},receive);
    client.submit({type:"check",source:"resource x = 1"},receive);
    expect(workers[0]?.terminated).toBe(true);
    const fresh=workers[1]!;
    fresh.respond(workers[0]!.requests[0]!);
    expect(results).toHaveLength(0);
    fresh.respond(fresh.requests[0]!);
    expect(results[0]?.response.requestId).toBe(2);
  });

  test("unexpected worker error is surfaced and a subsequent submit recovers", () => {
    const {workers,client,results,receive}=setup();
    client.submit({type:"check",source:"resource x = 1"},receive);
    workers[0]!.onerror?.({preventDefault(){}} as ErrorEvent);
    expect(results[0]?.response).toMatchObject({type:"error",report:null,ok:false});
    expect(workers[0]?.terminated).toBe(true);
    client.submit({type:"check",source:"resource x = 1"},receive);
    workers[1]!.respond(workers[1]!.requests[0]!);
    expect(results[1]?.response).toMatchObject({type:"result",ok:true});
  });

  test("worker factory failure does not throw to the UI", () => {
    const results: WorkerResponse[]=[];
    const client=new WorkerClient(()=>{throw Error("internal details");});
    expect(()=>client.submit({type:"check",source:""},result=>results.push(result))).not.toThrow();
    expect(results[0]).toMatchObject({type:"error",ok:false,report:null});
    expect(JSON.stringify(results)).not.toContain("internal details");
  });

  test("message deserialize failure is reported without crashing and dispose ignores late response", () => {
    const {workers,client,results,receive}=setup();
    client.submit({type:"check",source:"resource x = 1"},receive);
    workers[0]!.onmessageerror?.({} as MessageEvent);
    expect(results[0]?.response.type).toBe("error");
    client.submit({type:"check",source:""},receive);
    const worker=workers[1]!,callback=worker.onmessage;
    client.dispose();
    callback?.({data:executeWorkerRequest(worker.requests[0]!)} as MessageEvent<WorkerResponse>);
    expect(results).toHaveLength(1);
    expect(worker.terminated).toBe(true);
  });
});
