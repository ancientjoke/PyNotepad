// Recording sound while writing, and listening to it again.

import { uid } from "./geometry.js";
import { store } from "./store.js";
import { button, h, iconButton, time } from "./ui.js";

export const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

export class Recorder {
  constructor() {
    this.active = null;
    this.button = button("", () => this.stop(), { class: "chip recording", "aria-label": "Stop recording" });
  }

  async start(done) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 48000 }), parts = [];
    const active = { recorder, id: uid(), start: performance.now() };
    recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
    recorder.onstop = () => {
      clearInterval(active.clock);
      stream.getTracks().forEach((track) => track.stop());
      this.active = null;
      done(new Blob(parts, { type: recorder.mimeType.split(";")[0] }), (performance.now() - active.start) / 1000, active.id);
    };
    recorder.start(5000);
    this.active = active;
    const show = () => { this.button.textContent = `Stop ${time((performance.now() - active.start) / 1000)}`; };
    show();
    active.clock = setInterval(show, 500);
  }

  stop() {
    if (this.active?.recorder.state !== "inactive") this.active?.recorder.stop();
  }

  /** Remember what was said while something was written. */
  stamp(item) {
    if (!this.active) return item;
    return { ...item, a: [this.active.id, Math.max(0, Math.round((performance.now() - this.active.start) / 1000) - 3)] };
  }
}

let player = null;

/** Play a recording in a small bar at the bottom. */
export async function playing(sound, from = 0, more = []) {
  player?.close();
  const { blob } = await store.file(sound.file), url = URL.createObjectURL(blob), audio = new Audio(url);
  const position = h("input", { type: "range", min: 0, max: Math.ceil(sound.length), step: 0.5, value: from, "aria-label": "Position", oninput: () => { audio.currentTime = Number(position.value); } });
  const clock = h("span", {}, time(from)), toggle = button("Pause", () => (audio.paused ? audio.play() : audio.pause()), { class: "chip" });
  const bar = h("div", { class: "player", role: "group", "aria-label": sound.name }, toggle, button("\u2212 10 s", () => { audio.currentTime = Math.max(0, audio.currentTime - 10); }, { class: "chip" }), position, clock, more.map(([label, action]) => button(label, () => { player?.close(); action(); }, { class: "chip" })), iconButton("close", "Close Player", () => player.close()));
  player = { audio, close: () => { audio.pause(); URL.revokeObjectURL(url); bar.remove(); player = null; } };
  audio.onplay = audio.onpause = audio.onended = () => { toggle.textContent = audio.paused ? "Play" : "Pause"; };
  audio.ontimeupdate = () => { position.value = audio.currentTime; clock.textContent = time(audio.currentTime); };
  document.body.append(bar);
  await new Promise((resolve) => { audio.onloadedmetadata = resolve; audio.onerror = resolve; });
  audio.currentTime = from;
  await audio.play().catch(() => {});
}
