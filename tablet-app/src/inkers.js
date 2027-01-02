// The threads that draw writing for the tiles of a page. Where they are missing, or do not
// answer, everything is drawn by the page itself, only slower.

const COUNT = Math.max(1, Math.min(2, (globalThis.navigator?.hardwareConcurrency || 2) - 2));

let workers, next = 0;
const orders = []; // those that no thread has taken yet: [{ id, request, done }]

function start() {
  if (workers) return workers;
  workers = [];
  try {
    if (typeof OffscreenCanvas !== "function" || typeof Worker !== "function") return workers;
    for (let i = 0; i < COUNT; i++) {
      const worker = new Worker("inkpaint.js", { type: "module" });
      worker.onmessage = ({ data }) => {
        const { order } = worker;
        clearTimeout(worker.timer);
        worker.order = null;
        if (order?.id === data.id) { if (order.done) order.done(data.pictures || null); else data.pictures?.forEach((p) => p.close()); }
        work();
      };
      worker.onerror = (e) => { e.preventDefault?.(); stop(); };
      workers.push(worker);
    }
  } catch { stop(); }
  return workers;
}

/** They do not work here: whoever waits is told to do it alone. */
function stop() {
  const waiting = [...(workers || []).map((w) => w.order), ...orders.splice(0)].filter((o) => o?.done);
  workers?.forEach((w) => { clearTimeout(w.timer); w.terminate(); });
  workers = [];
  waiting.forEach((o) => o.done(null));
}

function work() {
  for (const worker of workers) {
    if (worker.order || !orders.length) continue;
    const order = (worker.order = orders.shift());
    worker.timer = setTimeout(stop, 8000);
    worker.postMessage({ id: order.id, ...order.request }, order.request.runs.map((r) => r.data.buffer));
  }
}

export const inkers = {
  /** Whether there are any. */
  get there() {
    return start().length > 0;
  },

  /** Order pictures: `done` gets them, or null if it did not work. Returns a function that takes the order back. */
  ask(request, done) {
    const order = { id: ++next, request, done };
    orders.push(order);
    work();
    return () => {
      order.done = null;
      const at = orders.indexOf(order);
      if (at >= 0) orders.splice(at, 1);
    };
  },
};
