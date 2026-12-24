// All days and times in the app are Oslo wall-clock time, wherever the phone is.
export const TZ = "Europe/Oslo";
const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function local(at) {
  const p = Object.fromEntries(parts.formatToParts(new Date(at)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export function toUtc(day, time) {
  const wall = Date.parse(`${day}T${time}:00Z`);
  let t = wall;
  for (let i = 0; i < 2; i++) {
    const l = local(t);
    t += wall - Date.parse(`${l.day}T${l.time}:00Z`);
  }
  return new Date(t).toISOString();
}
export const today = () => local(Date.now()).day;
export const shift = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export function shiftMonth(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
export const say = (day, options) => new Intl.DateTimeFormat("uk-UA", { timeZone: "UTC", ...options }).format(new Date(`${day}T12:00:00Z`));

// Estimated carbohydrates of a meal or drink.
export const CARBS = { none: ["майже 0", "до 5 г"], low: ["мало", "до 30 г"], medium: ["середньо", "30–65 г"], high: ["багато", "понад 65 г"] };

export function el(tag, props = {}, ...children) {
  const { dataset, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  Object.assign(node.dataset, dataset);
  node.append(...children.filter(x => x !== null && x !== undefined));
  return node;
}
