// What one knows and when it comes back: for the cards of the catalogue and for one's own.
import { settings } from "./settings.js";

const DAY = 864e5, WAIT = [0, 1, 3, 7, 16, 35]; // days until a card comes back

export const boxOf = (key) => settings.learn[key]?.[0] ?? 0;
export const keep = (key, known) => { const box = known ? Math.min(5, boxOf(key) + 1) : 0; settings.learn = { ...settings.learn, [key]: [box, Date.now() + WAIT[box] * DAY] }; };
export const isNew = (key) => !settings.learn[key];
export const isDue = (key, now = Date.now()) => Boolean(settings.learn[key]) && settings.learn[key][1] <= now;
export const forget = (keys) => { const learn = { ...settings.learn }; for (const k of keys) delete learn[k]; settings.learn = learn; };
export const shuffled = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; };
/** What to learn now: first what is due, then what is new, and only if there is neither, everything. */
export function queued(cards, most = 15) {
  const old = cards.filter((c) => isDue(c.key)), fresh = cards.filter((c) => isNew(c.key)), rest = cards.filter((c) => !isDue(c.key) && !isNew(c.key));
  return [...shuffled(old), ...shuffled(fresh), ...(old.length + fresh.length ? [] : shuffled(rest))].slice(0, most);
}
