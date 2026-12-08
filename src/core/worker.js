// worker_threads entry: loads the adapter once, then plays episodes on request.
// NOTE: worker_threads are NOT a sandbox. They run with the same process permissions;
// they exist for parallelism and so a runaway episode can be stopped with worker.terminate().
import { parentPort, workerData } from 'node:worker_threads';
import { createEngine } from './engine.js';
import { runEpisode } from './episode.js';

const enginePromise = createEngine(workerData);
enginePromise.catch(() => {});

parentPort.on('message', async (job) => {
  try {
    const engine = await enginePromise;
    const policy = await engine.policy(job.policy);
    const rec = runEpisode({ adapter: engine.adapter, spec: engine.spec, seed: job.seed, params: job.params, scenario: job.scenario, policy, maxSteps: job.maxSteps, trace: job.trace });
    parentPort.postMessage({ id: job.id, rec });
  } catch (e) {
    parentPort.postMessage({ id: job.id, fatal: `${e.name}: ${e.message}` });
  }
});
