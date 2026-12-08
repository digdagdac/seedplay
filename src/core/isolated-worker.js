// Worker entry for runIsolated(): one task per worker, then exit.
// NOTE: worker_threads are NOT a sandbox (same process permissions); they exist so runaway adapter
// code can be stopped with worker.terminate().
import { parentPort, workerData } from 'node:worker_threads';
import { createEngine } from './engine.js';

const { task } = workerData;
try {
  const engine = await createEngine(workerData);
  let value;
  if (task.op === 'spec') value = engine.spec;
  else if (task.op === 'doctor-play') {
    const { strictPlay } = await import('../doctor-play.js');
    value = strictPlay({ adapter: engine.adapter, spec: engine.spec, ...task, beat: b => parentPort.postMessage({ beat: b }) });
  } else throw new Error(`unknown isolated task: ${task.op}`);
  parentPort.postMessage({ value });
} catch (e) {
  parentPort.postMessage({ error: { name: e?.name || 'Error', message: e?.message || String(e) } });
}
