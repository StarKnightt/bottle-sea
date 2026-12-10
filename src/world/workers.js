// A small pool of the terrain workers.
import TerrainWorker from './terrain-worker.js?worker&inline';

export class Pool {
  constructor(size = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 2))) {
    this.idle = [];
    this.queue = [];
    this.waiting = new Map();
    this.nextId = 0;
    this.workers = Array.from({ length: size }, () => {
      const w = new TerrainWorker();
      w.onmessage = (e) => {
        const job = this.waiting.get(e.data.id);
        this.waiting.delete(e.data.id);
        this.idle.push(w);
        job.resolve(e.data);
        this.pump();
      };
      w.onerror = (e) => console.error('terrain worker:', e.message);
      this.idle.push(w);
      return w;
    });
  }

  run(job) {
    return new Promise((resolve) => {
      this.queue.push({ job: { ...job, id: this.nextId++ }, resolve });
      this.pump();
    });
  }

  pump() {
    while (this.idle.length && this.queue.length) {
      const w = this.idle.pop();
      const item = this.queue.shift();
      this.waiting.set(item.job.id, item);
      w.postMessage(item.job);
    }
  }

  close() {
    for (const w of this.workers) w.terminate();
  }
}
