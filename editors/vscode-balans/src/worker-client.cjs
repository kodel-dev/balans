"use strict";
const { Worker } = require("node:worker_threads");

function startSimulation(workerFile, source, maxWorkBudget) {
  let worker;
  let settled = false;
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  function finish(result) {
    if (settled) return;
    settled = true;
    resolve(result);
    if (worker) void worker.terminate().catch(() => {});
  }
  try {
    worker = new Worker(workerFile, { workerData: { source, maxWorkBudget } });
    worker.once("message", message => finish(message));
    worker.once("error", () => finish({ kind: "error", message: "Simulation worker failed." }));
    worker.once("exit", () => finish({ kind: "error", message: "Simulation worker stopped unexpectedly." }));
  } catch {
    finish({ kind: "error", message: "Could not start the simulation worker." });
  }
  return { promise, cancel: () => finish({ kind: "cancelled" }) };
}
module.exports = { startSimulation };
