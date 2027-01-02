// Illustrations for CSSE2010, chapters 33 to 53: every instruction and every part of the chip. See art.js.

import { art } from "./art.js";

const note = (a, s, x, y, c = "soft", size = 11, align = "center") => a.text(s, x, y, c, { size, align });
const bold = (a, s, x, y, c, size = 12, align = "center") => a.text(s, x, y, c, { size, align, bold: true });
const code = (a, s, x, y, c, size = 11, align = "center") => a.text(s, x, y, c, { size, align, mono: true });
/** A box with a name, and a second line below it. */
const cell = (a, x, y, w, h, c, s, under, { size = 12, mono = true } = {}) => { a.box(x, y, w, h, c, { fill: c === "soft" ? 0.05 : 0.16, lw: 1.3 }); a.text(s, x + w / 2, y + h / 2, c === "soft" ? null : c, { size, bold: true, mono }); if (under) note(a, under, x + w / 2, y + h + 11, null, 10.5); };
/** A signal from a list of [time, level]; `p(t)` is the place. */
const signal = (a, list, end, p, y, h, c, lw = 2) => { const q = []; list.forEach(([t, v], i) => { if (i) q.push([p(t), y + (list[i - 1][1] ? 0 : h)]); q.push([p(t), y + (v ? 0 : h)]); }); q.push([p(end), y + (list.at(-1)[1] ? 0 : h)]); a.line(q, c, lw); };

export const ART_2010D = [
  art("a33carry", "Two bytes are added one after the other, and the carry goes across", 480, 190, (a) => {
    [["r25", "2", "r23", "3", "r25", "6", 60], ["r24", "188", "r22", "132", "r24", "64", 280]].forEach(([r, v, s, w, t, z, x], i) => {
      cell(a, x, 28, 58, 30, "blue", v); cell(a, x + 72, 28, 58, 30, "orange", w); code(a, r, x + 29, 16); code(a, s, x + 101, 16);
      a.box(x, 86, 130, 34, "soft", { fill: 0.06 }); bold(a, i ? "add" : "adc", x + 65, 103, null, 13); a.arrow(x + 29, 60, x + 29, 84).arrow(x + 101, 60, x + 101, 84);
      cell(a, x + 36, 146, 58, 30, "green", z); a.arrow(x + 65, 122, x + 65, 144); code(a, t, x + 20, 161);
    });
    a.arrow(278, 103, 194, 103, "red", 2.2); bold(a, "C = 1", 236, 92, "red", 12); note(a, "2 + 3 + 1", 192, 161, null, 11); note(a, "188 + 132", 428, 153, null, 11); note(a, "= 256 + 64", 428, 169, null, 11);
  }),
  art("a34circle", "One pattern, two ways of reading it", 480, 230, (a) => {
    const cx = 130, cy = 115, r = 78, q = (v, k) => { const g = -Math.PI / 2 + (v / 256) * 2 * Math.PI; return [cx + k * Math.cos(g), cy + k * Math.sin(g)]; };
    a.circle(cx, cy, r, "soft", { lw: 2 });
    [[0, "0", "0"], [64, "64", "+64"], [127, "127", "+127"], [128, "128", "\u2212128"], [192, "192", "\u221264"], [255, "255", "\u22121"]].forEach(([v, u, s]) => { const out = v === 127 ? 20 : v === 128 ? 20 : v === 255 ? 18 : 18; a.line([q(v, r - 5), q(v, r + 5)], null, 1.6); const d = v === 255 ? -7 : v === 0 ? 7 : v === 127 ? -12 : v === 128 ? 12 : 0, [x, y] = q(v + d, r + out), [i, k] = q(v + d, r - 22); a.text(u, x, y, "blue", { size: 11.5, bold: true }); a.text(s, i, k, "orange", { size: 11, bold: true }); });
    bold(a, "outside: without sign", 360, 40, "blue", 12.5); code(a, "brlo  brsh", 360, 60, null, 12); note(a, "ask C", 360, 78);
    bold(a, "inside: with sign", 360, 118, "orange", 12.5); code(a, "brlt  brge", 360, 138, null, 12); note(a, "ask S = N xor V", 360, 156); note(a, "cp calculates all flags. Only the", 360, 190, null, 11); note(a, "branch decides which reading counts.", 360, 205, null, 11);
  }),
  art("a35map", "Who reaches what", 490, 250, (a) => {
    const row = (y, h, c, name, range) => { a.box(8, y, 150, h, c, { fill: 0.14 }); bold(a, name, 83, y + h / 2 - 6, c, 11.5); code(a, range, 83, y + h / 2 + 8, null, 10); };
    row(8, 34, "blue", "32 registers", "0x0000"); row(42, 30, "orange", "I/O 0 to 31", "0x0020"); row(72, 30, "orange", "I/O 32 to 63", "0x0040"); row(102, 34, "violet", "more I/O", "0x0060"); row(136, 60, "green", "SRAM 2048 bytes", "0x0100 \u2013 0x08FF"); row(208, 36, "red", "program memory", "own addresses");
    const bar = (x, y0, y1, c, s) => { a.line([[x, y0], [x, y1]], c, 5); s.forEach((t, i) => code(a, t, x + 10, (y0 + y1) / 2 + (i - (s.length - 1) / 2) * 15, null, 11, "left")); };
    bar(180, 44, 70, "orange", ["sbi cbi", "sbis sbic"]);
    bar(266, 44, 100, "orange", ["in  out"]); bar(338, 12, 192, "green", ["lds  sts", "ld   st", "ldd  std"]); bar(428, 140, 192, "blue", ["push", "pop"]); bar(180, 212, 240, "red", ["lpm  spm"]);
  }),
  art("a36chain", "Times 2 and divided by 2 with 16 bits", 480, 200, (a) => {
    const byte = (x, y, s, c) => { for (let i = 0; i < 8; i++) a.box(x + i * 20, y, 20, 24, c, { fill: 0.1, lw: 1.1 }); code(a, s, x + 80, y - 10, c, 12); };
    bold(a, "left: begin below", 8, 14, null, 12, "left"); byte(64, 40, "rol r25", "orange"); byte(266, 40, "lsl r24", "blue"); a.box(232, 40, 24, 24, "red", { fill: 0.2 }).text("C", 244, 52, "red", { bold: true }); a.arrow(266, 52, 257, 52, "red", 2).arrow(232, 52, 225, 52, "red", 2); a.arrow(446, 52, 428, 52, null, 2); code(a, "0", 456, 52, null, 13); a.arrow(62, 52, 46, 52, null, 2); code(a, "C", 36, 52, "red", 13);
    bold(a, "right: begin above", 8, 110, null, 12, "left"); byte(64, 138, "lsr r25", "blue"); byte(266, 138, "ror r24", "orange"); a.box(232, 138, 24, 24, "red", { fill: 0.2 }).text("C", 244, 150, "red", { bold: true }); a.arrow(225, 150, 232, 150, "red", 2).arrow(257, 150, 266, 150, "red", 2); a.arrow(44, 150, 62, 150, null, 2); code(a, "0", 36, 150, null, 13); a.arrow(428, 150, 444, 150, null, 2); code(a, "C", 456, 150, "red", 13); note(a, "the bit that falls out waits in C until the next instruction fetches it", 240, 186, null, 11);
  }),
  art("a37mul", "16 by 16 bits: four products, each at its place", 480, 210, (a) => {
    const w = 70, X = (k) => 380 - k * w; ["byte 0", "byte 1", "byte 2", "byte 3"].forEach((s, k) => note(a, s, X(k) + w / 2, 12)); for (let k = 0; k < 4; k++) a.dash([[X(k), 20], [X(k), 196]], "soft", 0.8, 3, 4); a.dash([[450, 20], [450, 196]], "soft", 0.8, 3, 4);
    const two = (k, y, c, s) => { a.box(X(k + 1), y, 2 * w, 26, c, { fill: 0.16 }); code(a, s, X(k), y + 13, c, 12.5); };
    two(0, 28, "blue", "a0 \u00b7 b0"); two(1, 62, "orange", "a1 \u00b7 b0"); two(1, 96, "orange", "a0 \u00b7 b1"); two(2, 130, "green", "a1 \u00b7 b1"); a.line([[166, 166], [454, 166]], null, 1.6); for (let k = 0; k < 4; k++) cell(a, X(k) + 6, 172, w - 12, 24, "soft", `r${16 + k}`);
    note(a, "a1 counts 256,", 84, 60, null, 11); note(a, "so its products stand", 84, 75, null, 11); note(a, "one byte further left", 84, 90, null, 11);
  }),
  art("a38frame", "The frame of a function on the stack", 480, 230, (a) => {
    const rows = [["free", "soft", "SP, Y \u2192"], ["a", "orange", "Y+1"], ["b", "orange", "Y+2"], ["old YH", "blue", ""], ["old YL", "blue", ""], ["return address", "green", ""], ["return address", "green", ""], ["of the caller", "soft", ""]];
    rows.forEach(([s, c, l], i) => { a.box(170, 12 + i * 26, 150, 26, c, { fill: c === "soft" ? 0.04 : 0.16, lw: 1.2 }); a.text(s, 245, 25 + i * 26, null, { size: 12 }); if (l) code(a, l, 160, 25 + i * 26, i ? "orange" : "red", 12, "right"); });
    a.arrow(346, 210, 346, 20, "soft", 1.8); note(a, "grows towards", 400, 100, null, 11); note(a, "smaller addresses", 400, 115, null, 11); code(a, "ldd r24, Y+1", 70, 120, null, 11); note(a, "fetches a", 70, 136);
  }),
  art("a39time", "What passes before an interrupt begins to work", 490, 150, (a) => {
    const S = [[4, "address to stack", "blue"], [3, "jmp", "orange"], [2, "push", "green"], [1, "in", "green"], [2, "push", "green"], [8, "the work", "red"], [9, "pop, out, pop, reti", "green"]], k = 16; let x = 14;
    S.forEach(([n, s, c], i) => { a.box(x, 50, n * k, 32, c, { fill: 0.22, lw: 1.2 }); a.text(String(n), x + (n * k) / 2, 66, c, { size: 12, bold: true }); if (i < 2 || i > 4) note(a, s, x + (n * k) / 2, 96, null, 10.5); x += n * k; }); note(a, "push, in, push", 14 + 9.5 * k, 110, null, 10.5); a.line([[14 + 7 * k, 88], [14 + 12 * k, 88]], "green", 1.4); a.both(14, 32, 14 + 12 * k, 32, null, 1.4); bold(a, "12 cycles = 1.5 \u00b5s", 14 + 6 * k, 20, null, 12); a.arrow(14, 134, 14, 86, "red", 1.8); note(a, "the event", 20, 140, "red", 11, "left"); note(a, "main program stands still for the whole length", 330, 140, null, 11);
  }),
  art("a40regs", "What each register is for in C", 490, 170, (a) => {
    for (let i = 0; i < 32; i++) { const x = 8 + (i % 16) * 29.5, y = i < 16 ? 26 : 78, c = i === 0 ? "soft" : i === 1 ? "red" : i >= 2 && i <= 17 || i === 28 || i === 29 ? "blue" : "green"; a.box(x, y, 28, 30, c, { fill: 0.18, lw: 1.1 }).text(`r${i}`, x + 14, y + 15, c === "soft" ? null : c, { size: 10.5, bold: true, mono: true }); }
    a.line([[245, 110], [300, 110]], null, 1.4); note(a, "1st", 272, 120); a.line([[186, 110], [241, 110]], null, 1.4); note(a, "2nd", 213, 120); a.line([[127, 110], [182, 110]], null, 1.4); note(a, "3rd parameter", 138, 120, "soft", 11, "center");
    [["always 0", "red"], ["save before changing", "blue"], ["free to use", "green"]].forEach(([s, c], i) => { const x = 20 + i * 160; a.box(x, 142, 16, 16, c, { fill: 0.3 }); note(a, s, x + 24, 150, null, 12, "left"); });
  }),
  art("a41modes", "The four ways of counting, and what the pin makes of them", 490, 372, (a) => {
    const rows = [["normal", "blue"], ["CTC", "orange"], ["fast PWM", "green"], ["phase correct", "violet"]], x0 = 96, W = 380, H = 46;
    rows.forEach(([n, c], i) => {
      const y = 20 + i * 88, b = y + H; bold(a, n, 84, y + (i === 1 ? 26 : 13), c, 12, "right"); a.line([[x0, b], [x0 + W, b]], "soft", 1); a.dash([[x0, y], [x0 + W, y]], "soft", 0.8, 3, 4);
      if (i === 0) { a.line([[x0, b], [x0 + 250, y], [x0 + 250, b], [x0 + 380, y + 22]], c, 2); note(a, "255", x0 - 6, y, null, 10, "right"); note(a, "overflow: TOV", x0 + 258, y - 8, "red", 10.5, "left"); a.dot(x0 + 250, y, "red", 3.4); note(a, "no pin is needed: this is a clock", x0 + 130, b + 18, null, 11); }
      else if (i === 1) { for (let k = 0; k < 4; k++) { const s = x0 + k * 95; a.line([[s, b], [s + 95, y + 8], [s + 95, b]], c, 2); a.dot(s + 95, y + 8, "red", 3); } note(a, "OCR", x0 - 6, y + 8, null, 10, "right"); const q = []; for (let k = 0; k < 4; k++) q.push([x0 + k * 95, b + (k % 2 ? 10 : 26)], [x0 + (k + 1) * 95, b + (k % 2 ? 10 : 26)]); a.line(q, null, 1.8); note(a, "toggle", x0 - 6, b + 18, null, 10, "right"); }
      else if (i === 2) { a.dash([[x0, y + 30], [x0 + W, y + 30]], "red", 1, 4, 3); note(a, "OCR", x0 - 6, y + 30, "red", 10, "right"); const q = []; for (let k = 0; k < 4; k++) { const s = x0 + k * 95, m = s + 95 * (16 / H); a.line([[s, b], [s + 95, y], [s + 95, b]], c, 2); q.push([s, b + 10], [m, b + 10], [m, b + 26], [s + 95, b + 26]); } a.line(q, null, 1.8); note(a, "on at 0", x0 - 6, b + 18, null, 10, "right"); }
      else { a.dash([[x0, y + 30], [x0 + W, y + 30]], "red", 1, 4, 3); note(a, "OCR", x0 - 6, y + 30, "red", 10, "right"); a.line([[x0, b], [x0 + 95, y], [x0 + 190, b], [x0 + 285, y], [x0 + 380, b]], c, 2); const d = 95 * (16 / H); a.line([[x0, b + 10], [x0 + d, b + 10], [x0 + d, b + 26], [x0 + 190 - d, b + 26], [x0 + 190 - d, b + 10], [x0 + 190 + d, b + 10], [x0 + 190 + d, b + 26], [x0 + 380 - d, b + 26], [x0 + 380 - d, b + 10], [x0 + 380, b + 10]], null, 1.8); note(a, "the pulse keeps its middle", x0 + 190, b + 36, null, 10.5); }
    });
  }),
  art("a42capture", "The edge takes a photograph of the count", 490, 230, (a) => {
    const p = (t) => 70 + t * 40, c = (t) => 150 - ((t * 15) % 100) * 1.1; signal(a, [[0, 0], [2, 1], [3.6, 0], [7, 1], [8.6, 0]], 10, p, 14, 24, "blue", 2.2); code(a, "D6", 60, 26, "blue", 12, "right"); code(a, "TCNT1", 60, 90, null, 12, "right");
    a.line([[p(0), 150], [p(6.667), 40 + 0]], null, 0.01); a.line([[p(0), 150], [p(6.667), 60]], "orange", 2).line([[p(6.667), 60], [p(6.667), 150]], "orange", 1.2).line([[p(6.667), 150], [p(10), 105]], "orange", 2); a.line([[p(0), 150], [p(10), 150]], "soft", 1);
    const y = (t) => (t < 6.667 ? 150 - t * 13.5 : 150 - (t - 6.667) * 13.5); [[2, "c1 = 20 000"], [7, "c2 = 3 000"]].forEach(([t, s]) => { a.dash([[p(t), 40], [p(t), 176]], "red", 1.2).dot(p(t), y(t), "red", 3.6); a.box(p(t) - 46, 178, 92, 24, "red", { fill: 0.14 }); code(a, s, p(t), 190, null, 11); }); code(a, "ICR1", 12, 190, "red", 12, "left"); note(a, "overflow", p(6.667) - 6, 54, null, 10.5, "right"); note(a, "3 000 \u2212 20 000 = 48 536 in 16 bits: right in spite of the overflow", 250, 220, null, 11);
  }),
  art("a44sar", "Ten questions, ten bits: successive approximation", 490, 220, (a) => {
    const x0 = 60, w = 62, Y = (v) => 180 - v * 150, V = 0.66; a.axes(x0, 180, 420, 168, "", ""); a.dash([[x0, Y(V)], [470, Y(V)]], "red", 1.6); a.text("3.3 V", 54, Y(V), "red", { align: "right", bold: true }); note(a, "5 V", 54, Y(1), null, 11, "right"); note(a, "0", 54, 180, null, 11, "right");
    let low = 0, size = 0.5; for (let i = 0; i < 6; i++) { const t = low + size, yes = V >= t, x = x0 + 8 + i * w; a.line([[x, Y(t)], [x + w, Y(t)]], "blue", 2.4); if (yes) low = t; const n = low + size / 2; if (i < 5) a.line([[x + w, Y(t)], [x + w, Y(n)]], "blue", 1.2); a.text(yes ? "1" : "0", x + w / 2, 196, yes ? "green" : "soft", { size: 14, bold: true, mono: true }); size /= 2; } note(a, "...", x0 + 8 + 6 * w + 12, 196); note(a, "is it above?", x0 + 8 + w / 2, Y(0.5) + 12, null, 10.5); note(a, "first bit: half the reference", x0 + 10, 212, null, 11, "left");
  }),
  art("a45frame", "One byte on the line, and where the receiver looks", 490, 220, (a) => {
    const p = (t) => 22 + t * 40, bits = [1, 0, 0, 0, 0, 0, 1, 0]; signal(a, [[0, 1], [0.5, 0], ...bits.map((b, i) => [1.5 + i, b]), [9.5, 1]], 11.4, p, 34, 40, "blue", 2.4); ["start", ...bits.map(String), "stop"].forEach((s, i) => { a.text(s, p(i + 1), 90, i && i < 9 ? null : "orange", { size: 11.5, bold: true }); a.dash([[p(i + 0.5), 28], [p(i + 0.5), 80]], "soft", 0.7, 3, 4); a.arrow(p(i + 1), 22, p(i + 1), 33, "red", 1.4, 5); }); note(a, "'A' = 0x41 = 0100 0001, lowest bit first", 245, 10, null, 11.5);
    a.box(60, 112, 400, 66, "soft", { fill: 0.04 }); for (let i = 0; i < 16; i++) { const x = 78 + i * 24.2, m = i >= 7 && i <= 9; a.line([[x, 134], [x, m ? 156 : 148]], m ? "red" : "soft", m ? 2.4 : 1.4); note(a, String(i + 1), x, 124, m ? "red" : "soft", 9.5); } note(a, "one bit, looked at 16 times: samples 8, 9, 10 decide by majority", 260, 168, null, 11); a.line([[p(1.5), 80], [62, 112]], "soft", 0.9).line([[p(2.5), 80], [458, 112]], "soft", 0.9); note(a, "after 10 bits the clocks may be apart by less than half a bit: about 5 %", 245, 200, null, 11);
  }),
  art("a46ring", "Two shift registers in a ring", 480, 170, (a) => {
    const reg = (x, c, n) => { bold(a, n, x + 88, 22, c, 13); for (let i = 0; i < 8; i++) a.box(x + i * 22, 36, 22, 28, c, { fill: 0.14, lw: 1.1 }).text(String(7 - i), x + i * 22 + 11, 50, null, { size: 10.5, mono: true }); }; reg(20, "blue", "master"); reg(284, "orange", "slave");
    a.line([[20, 50], [8, 50], [8, 92], [472, 92], [472, 50]], null, 1.8).arrow(472, 50, 461, 50, null, 1.8); a.line([[284, 50], [240, 50]], null, 1.8).arrow(240, 50, 197, 50, null, 1.8); note(a, "MISO", 240, 40, null, 11); note(a, "MOSI", 240, 102, null, 11); a.arrow(108, 138, 108, 68, "green", 1.4).line([[108, 138], [372, 138]], "green", 1.4).arrow(372, 138, 372, 68, "green", 1.4); a.text("SCK from the master moves both by one place", 240, 128, "green", { size: 11.5 }); note(a, "after 8 beats the two bytes have changed places", 240, 158, null, 11.5);
  }),
  art("a46modes", "The four modes of SPI", 490, 250, (a) => {
    const p = (t) => 96 + t * 46; [["mode 0", 0, 0], ["mode 1", 0, 1], ["mode 2", 1, 0], ["mode 3", 1, 1]].forEach(([n, pol, pha], i) => { const y = 14 + i * 42; bold(a, n, 84, y + 13, pol ? "orange" : "blue", 12, "right"); const list = [[0, pol]]; for (let k = 0; k < 8; k++) list.push([1 + k, (k % 2 ? pol : 1 - pol)]); signal(a, list, 8.4, p, y, 24, pol ? "orange" : "blue", 2); for (let k = pha; k < 8; k += 2) a.dot(p(1 + k), y + 12, "red", 4); });
    a.line([[p(0.4), 190], [p(0.5), 180], [p(2.4), 180], [p(2.6), 200], [p(4.4), 200], [p(4.6), 180], [p(6.4), 180], [p(6.6), 200], [p(8.3), 200]], "green", 1.8).line([[p(0.4), 190], [p(0.5), 200], [p(2.4), 200], [p(2.6), 180], [p(4.4), 180], [p(4.6), 200], [p(6.4), 200], [p(6.6), 180], [p(8.3), 180]], "green", 1.8); code(a, "data", 84, 190, "green", 12, "right"); ["bit 7", "bit 6", "bit 5", "bit 4"].forEach((s, i) => note(a, s, p(1.5 + 2 * i), 190, null, 10.5)); a.dot(110, 226, "red", 4); note(a, "here the bit is read. Mode 0: clock rests low, first edge.", 122, 226, null, 11.5, "left");
  }),
  art("a47frame", "I2C: start, address, answer, data, stop", 490, 180, (a) => {
    const p = (t) => 46 + t * 20.5, y = 22, z = 84; code(a, "SDA", 36, y + 14, "blue", 12, "right"); code(a, "SCL", 36, z + 14, "orange", 12, "right"); const bits = [1, 0, 1, 0, 0, 0, 0, 0, "A"], sda = [[0, 1], [1, 0]]; bits.forEach((b, i) => sda.push([2 + i * 2 - 0.3, b === "A" ? 0 : b])); sda.push([19.7, 0], [20.8, 1]); signal(a, sda, 21.5, p, y, 28, "blue", 2.2); const scl = [[0, 1], [1.5, 0]]; for (let i = 0; i < 9; i++) scl.push([2.4 + i * 2, 1], [3.4 + i * 2, 0]); scl.push([20.3, 1]); signal(a, scl, 21.5, p, z, 28, "orange", 2.2);
    bits.forEach((b, i) => note(a, b === "A" ? "ACK" : String(b), p(2.9 + i * 2), 64, b === "A" ? "green" : null, b === "A" ? 10.5 : 12)); note(a, "start", p(0.9), 12, "red", 11); note(a, "stop", p(20.8), 12, "red", 11); a.both(p(2), 128, p(15.6), 128, null, 1.3); note(a, "address 0x50, 7 bits", p(8.8), 142, null, 11.5); a.both(p(15.8), 128, p(17.6), 128, null, 1.3); note(a, "write", p(16.7), 142, null, 11); note(a, "data only changes while SCL is low. SDA falls or rises while SCL is high: start, stop", 245, 168, null, 11);
  }),
  art("a49sleep", "Awake for a moment, asleep for the rest", 490, 170, (a) => {
    a.axes(50, 120, 420, 100, "", ""); note(a, "current", 44, 24, null, 11, "right"); for (let i = 0; i < 4; i++) { const x = 66 + i * 100; a.fill([[x, 120], [x, 40], [x + 6, 40], [x + 6, 120]], "red", 0.5); a.line([[x, 117], [x, 40], [x + 6, 40], [x + 6, 117], [x + 100, 117]], "red", 1.6); } note(a, "5 mA for 1 ms", 120, 42, "red", 11); note(a, "5 \u00b5A for 999 ms", 219, 104, null, 11); a.both(66, 136, 166, 136, null, 1.3); note(a, "1 s, woken by the watchdog or by timer 2", 176, 150, null, 11); a.tex("I_{avg} \\approx 0.01\\,\\text{mA}", 424, 60, "green", { size: 12 });
  }),
  art("a50keypad", "A keypad: one row is pulled low, the columns are read", 480, 270, (a) => {
    const K = ["123A", "456B", "789C", "*0#D"], X = (c) => 180 + c * 62, Y = (r) => 44 + r * 48; for (let r = 0; r < 4; r++) { const on = r === 1; a.line([[120, Y(r)], [X(3) + 24, Y(r)]], on ? "red" : "soft", on ? 2.4 : 1.4); code(a, `A${r}`, 110, Y(r), on ? "red" : null, 12, "right"); note(a, on ? "output, 0" : "input", 78, Y(r), on ? "red" : "soft", 10.5, "right"); } for (let c = 0; c < 4; c++) { const hit = c === 2; a.line([[X(c), 24], [X(c), 226]], hit ? "red" : "blue", hit ? 2.4 : 1.4); code(a, `A${4 + c}`, X(c), 238, hit ? "red" : "blue", 12); code(a, hit ? "0" : "1", X(c), 254, hit ? "red" : null, 13); }
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { const on = r === 1 && c === 2; a.box(X(c) + 5, Y(r) - 27, 28, 22, on ? "red" : "soft", { fill: on ? 0.35 : 0.1, lw: 1.1 }).text(K[r][c], X(c) + 19, Y(r) - 16, null, { size: 12, bold: true }); if (on) a.dot(X(c), Y(r), "red", 5); } note(a, "pull-ups", 448, 238, null, 11); note(a, "6 is pressed", 448, 88, "red", 11.5);
  }),
  art("a50encoder", "Which contact changes first tells the direction", 490, 190, (a) => {
    const p = (t) => 66 + t * 24, A = [], B = []; for (let i = 0; i < 4; i++) { A.push([i * 4 + 1, 1], [i * 4 + 3, 0]); B.push([i * 4 + 2, 1], [i * 4 + 4, 0]); } const half = (l) => l.filter(([t]) => t < 9); signal(a, [[0, 0], ...half(A)], 8.6, p, 20, 24, "blue", 2.2); signal(a, [[0, 0], ...half(B)], 8.6, p, 64, 24, "orange", 2.2); code(a, "A", 54, 32, "blue", 13, "right"); code(a, "B", 54, 76, "orange", 13, "right"); ["00", "01", "11", "10", "00", "01", "11", "10"].forEach((s, i) => code(a, s, p(i + 0.5), 104, null, 11)); note(a, "B A", 54, 104, null, 10.5, "right"); note(a, "to the right: +1 each", p(4), 122, "green", 11.5);
    const c = [380, 84], r = 46, S = ["00", "01", "11", "10"]; S.forEach((s, i) => { const g = -Math.PI / 2 + i * Math.PI / 2, x = c[0] + r * Math.cos(g) * 1.3, y = c[1] + r * Math.sin(g); a.box(x - 17, y - 12, 34, 24, "violet", { fill: 0.16 }).text(s, x, y, null, { size: 13, bold: true, mono: true }); }); a.bend([399, 42], [432, 48], [438, 70], "green", 1.8).bend([438, 98], [432, 122], [399, 126], "green", 1.8).bend([361, 126], [328, 122], [322, 98], "green", 1.8).bend([322, 70], [328, 48], [361, 42], "green", 1.8); note(a, "+1", 440, 44, "green", 12); note(a, "the other way round: \u22121", 380, 158, "red", 11.5); note(a, "bouncing: +1, \u22121, +1 \u2026 and cancels itself", 245, 180, null, 11.5);
  }),
  art("a51mux", "Four digits, one after the other", 490, 200, (a) => {
    const p = (t) => 90 + t * 24, c = ["blue", "orange", "green", "violet"]; for (let i = 0; i < 4; i++) { signal(a, [[0, 0], ...[0, 1, 2, 3].flatMap((k) => [[k * 4 + i + 0.1, 1], [k * 4 + i + 1, 0]])].filter(([t]) => t < 16), 16, p, 14 + i * 30, 18, c[i], 1.9); code(a, `C${i}`, 80, 23 + i * 30, c[i], 12, "right"); } "7021".repeat(4).split("").forEach((d, i) => { a.box(p(i), 136, 24, 22, c[i % 4], { fill: 0.18, lw: 1 }).text(d, p(i) + 12, 147, null, { size: 12, bold: true }); }); code(a, "port A", 80, 147, null, 11, "right"); a.both(p(0), 172, p(4), 172, null, 1.3); note(a, "4 \u00b7 4 ms = 16 ms: each digit 62 times per second", p(4) + 8, 172, null, 11, "left"); note(a, "between two digits everything is off for a moment", 280, 191, null, 11);
  }),
  art("a52fixed", "Fixed point: 8 bits before the point, 8 after it", 480, 150, (a) => {
    const s = "0000001010000000"; [...s].forEach((b, i) => { const c = i < 8 ? "blue" : "orange"; a.box(20 + i * 27 + (i > 7 ? 8 : 0), 34, 27, 28, c, { fill: b === "1" ? 0.35 : 0.08, lw: 1.1 }).text(b, 33 + i * 27 + (i > 7 ? 8 : 0), 48, null, { size: 13, bold: b === "1", mono: true }); }); a.dot(240, 64, "red", 3.6); ["128", "", "", "", "", "4", "2", "1", "1/2", "1/4", "1/8", "", "", "", "", "1/256"].forEach((n, i) => n && note(a, n, 33 + i * 27 + (i > 7 ? 8 : 0), 22, null, 10)); bold(a, "whole part: x >> 8", 128, 84, "blue", 12); bold(a, "fraction: x & 0xFF", 352, 84, "orange", 12); a.tex("640 = 2.5\\cdot256", 240, 118, null, { size: 15 }); note(a, "adding and subtracting: as usual. Multiplying: shift right by 8 afterwards", 240, 142, null, 11);
  }),
];
