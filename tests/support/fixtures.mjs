/** Loads a fixture file and fills its date tokens relative to today, so the
 *  same fixture stays "upcoming" whenever the suite runs.
 *    @D7@     -> YYYYMMDD seven days from now (iCal) or YYYY-MM-DD in a .csv
 *    @D12_US@ -> M/D/YYYY twelve days from now
 *  Any other @NAME@ token is filled from `extra`. */
import { readFileSync } from 'node:fs';

const pad = (n) => String(n).padStart(2, '0');
export function dayParts(offset, from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset);
  return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
}
/** 20270115T180000Z */
export const icsUtc = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export function loadFixture(path, extra = {}, from = new Date()) {
  const csv = path.endsWith('.csv');
  return readFileSync(path, 'utf8').replace(/@([A-Z0-9_]+)@/g, (whole, name) => {
    const us = /^D(\d+)_US$/.exec(name);
    if (us) { const p = dayParts(Number(us[1]), from); return `${p.m}/${p.d}/${p.y}`; }
    const day = /^D(\d+)$/.exec(name);
    if (day) { const p = dayParts(Number(day[1]), from); return csv ? `${p.y}-${pad(p.m)}-${pad(p.d)}` : `${p.y}${pad(p.m)}${pad(p.d)}`; }
    return name in extra ? extra[name] : whole;
  });
}
