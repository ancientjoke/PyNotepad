// The to-do list as data: days with entries on numbered lines. What it looks like is in todo.js.
//
//   { days: { "2026-12-31": [{ id, row, span, done, text and/or ink: [strokes] }] },
//     weekly: [{ id, day (0: Monday), from: "2026-12-31", row, span, text, ink, done: { date: 1 }, gone: { date: 1 } }] }
//
// `row` is the line of the day where an entry begins, `span` how many lines it takes. Strokes are
// placed relative to the beginning of their entry.

import { uid } from "./geometry.js";

const two = (n) => String(n).padStart(2, "0");
/** Days are named in the time of the tablet: "2026-12-31". Noon avoids trouble with summer time. */
export const keyOf = (date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
export const dateOf = (key) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (key, n) => { const d = dateOf(key); d.setDate(d.getDate() + n); return keyOf(d); };
export const weekday = (key) => (dateOf(key).getDay() + 6) % 7;
export const mondayOf = (key) => addDays(key, -weekday(key));
export const today = () => keyOf(new Date());
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayName = (key) => `${DAYS[weekday(key)]} ${dateOf(key).getDate()}`;
/** "28 Dec to 3 Jan", or "4 to 10 Jan" */
export const weekName = (monday) => { const a = dateOf(monday), b = dateOf(addDays(monday, 6)); return `${a.getDate()}${a.getMonth() === b.getMonth() ? "" : ` ${MONTHS[a.getMonth()]}`} to ${b.getDate()} ${MONTHS[b.getMonth()]}`; };
export const weeksFrom = (monday, now = today()) => Math.round((dateOf(monday) - dateOf(mondayOf(now))) / 6048e5);
export const weekTitle = (n) => ({ [-1]: "Last week", 0: "This week", 1: "Next week" }[n] || (n > 0 ? `In ${n} weeks` : `${-n} weeks ago`));

export const empty = () => ({ days: {}, weekly: [] });
const inOrder = (list) => [...list].sort((a, b) => a.row - b.row);
/** Nothing lies on top of something else: what is in the way moves down. */
export function settled(list, first = null) {
  const out = [];
  let free = 0;
  for (const e of inOrder(list).sort((a, b) => a.row - b.row || (b.id === first) - (a.id === first))) { const row = Math.max(e.row, free); out.push(row === e.row ? e : { ...e, row }); free = row + (e.span || 1); }
  return out;
}
/** All entries of a day, also those that come every week. */
export function entriesOn(data, key) {
  const weekly = data.weekly.filter((w) => w.day === weekday(key) && key >= w.from && !w.gone?.[key]).map(({ done, gone, from, day, ...e }) => ({ ...e, done: Boolean(done?.[key]), weekly: true }));
  return settled([...(data.days[key] || []), ...weekly]);
}
const setDay = (data, key, list) => { const days = { ...data.days, [key]: settled(list) }; if (!list.length) delete days[key]; return { ...data, days }; };
/** The first line of a day on which nothing stands, from `row` on. */
export function freeRow(data, key, row = 0) {
  const used = entriesOn(data, key), taken = (r) => used.some((e) => r >= e.row && r < e.row + (e.span || 1));
  while (taken(row)) row++;
  return row;
}
export const entryAt = (data, key, row) => entriesOn(data, key).find((e) => row >= e.row && row < e.row + (e.span || 1)) || null;

export function add(data, key, entry) {
  const made = { id: uid(), row: freeRow(data, key), span: 1, done: false, ...entry };
  return setDay(data, key, [...(data.days[key] || []), made]);
}
/** Change an entry, on this day or in all weeks if it comes every week. */
export function change(data, key, id, values) {
  if (data.weekly.some((w) => w.id === id)) {
    const { done, ...rest } = values;
    return { ...data, weekly: data.weekly.map((w) => (w.id !== id ? w : { ...w, ...rest, ...(done === undefined ? {} : { done: done ? { ...w.done, [key]: 1 } : Object.fromEntries(Object.entries(w.done || {}).filter(([k]) => k !== key)) }) })) };
  }
  return setDay(data, key, (data.days[key] || []).map((e) => (e.id === id ? { ...e, ...values } : e)));
}
export const toggle = (data, key, id) => change(data, key, id, { done: !entriesOn(data, key).find((e) => e.id === id)?.done });
/** Take an entry away: one that comes every week only on this day, unless `always`. */
export function remove(data, key, id, always = false) {
  if (data.weekly.some((w) => w.id === id)) return { ...data, weekly: always ? data.weekly.filter((w) => w.id !== id) : data.weekly.map((w) => (w.id === id ? { ...w, gone: { ...w.gone, [key]: 1 } } : w)) };
  return setDay(data, key, (data.days[key] || []).filter((e) => e.id !== id));
}
export function move(data, from, id, to) {
  const entry = entriesOn(data, from).find((e) => e.id === id);
  if (!entry || from === to) return data;
  const { weekly, row, ...rest } = entry;
  return add(remove(data, from, id), to, { ...rest, ...(weekly ? { id: uid() } : {}) });
}
/** From now on every week, or only this once again. */
export function repeat(data, key, id) {
  const found = data.weekly.find((w) => w.id === id);
  if (found) { const { day, from, done, gone, ...entry } = found; return setDay({ ...data, weekly: data.weekly.filter((w) => w.id !== id) }, key, [...(data.days[key] || []), { ...entry, done: Boolean(done?.[key]) }]); }
  const entry = (data.days[key] || []).find((e) => e.id === id);
  if (!entry) return data;
  const { done, ...rest } = entry;
  return { ...remove(data, key, id), weekly: [...data.weekly, { ...rest, day: weekday(key), from: key, done: done ? { [key]: 1 } : {}, gone: {} }] };
}
/** An entry becomes part of the one above. `shift(strokes, lines)` moves writing down. */
export function join(data, key, id, shift) {
  const list = entriesOn(data, key), i = list.findIndex((e) => e.id === id), [above, entry] = [list[i - 1], list[i]];
  if (!above || !entry || above.weekly || entry.weekly) return data;
  const lines = entry.row - above.row, ink = [...(above.ink || []), ...(entry.ink ? shift(entry.ink, lines) : [])], text = [above.text, entry.text].filter(Boolean).join(" ");
  return change(remove(data, key, id), key, above.id, { ...(ink.length ? { ink, span: lines + (entry.span || 1) } : {}), ...(text ? { text } : {}) });
}
/** Each line of writing on its own: `parts` as [{ row, ink }], the first one keeps the entry. */
export function split(data, key, id, parts) {
  const [first, ...rest] = parts;
  return rest.reduce((d, part) => add(d, key, { ...part, span: 1 }), change(data, key, id, { ...first, span: 1 }));
}

/** What was not done on earlier days, the oldest first: [{ key, entry }] */
export const leftOver = (data, now = today()) => Object.keys(data.days).filter((k) => k < now).sort().flatMap((key) => entriesOn({ ...data, weekly: [] }, key).filter((e) => !e.done).map((entry) => ({ key, entry })));
/** Bring all of that to today. */
export const carry = (data, now = today()) => leftOver(data, now).reduce((d, { key, entry }) => move(d, key, entry.id, now), data);
/** For the note on the home screen. */
export function summary(data, now = today()) {
  const open = entriesOn(data, now).filter((e) => !e.done), later = Array.from({ length: 6 - weekday(now) }, (_, i) => entriesOn(data, addDays(now, i + 1)).filter((e) => !e.done).length).reduce((a, b) => a + b, 0);
  return { open, later, old: leftOver(data, now).length, all: entriesOn(data, now).length };
}
/** Two lists as one, for a backup: what is there already stays as it is. */
export function merged(mine, other) {
  let out = { days: { ...mine.days }, weekly: [...mine.weekly, ...(other.weekly || []).filter((w) => !mine.weekly.some((m) => m.id === w.id))] };
  const known = new Set([...Object.values(mine.days).flat(), ...mine.weekly].map((e) => e.id));
  for (const [key, list] of Object.entries(other.days || {})) for (const e of list) if (!known.has(e.id)) out = setDay(out, key, [...(out.days[key] || []), { ...e, row: freeRow(out, key, e.row) }]);
  return out;
}
