// ---------------------------------------------------------------------------
// Levels and discovery
// ---------------------------------------------------------------------------
import { DAY_MS, asList, domainOf, keyText, parseTime, startOfDay } from "./helpers.js";

// A level (0..3) from a number (1-3, or 0 for the low-carbon level) or a text: the colours of the ecowatt and
// MyElectricalData integrations (Vert / Orange / Rouge), the sentences of My EcoWatt by RTE, English words.
export const levelOf = (v) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" || /^\s*\d+(\.0+)?\s*$/.test(String(v))) {
    const n = Math.round(Number(v));
    return n >= 0 && n <= 3 ? n : null;
  }
  const s = String(v)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  if (/unknown|unavailable|none/.test(s)) return null;
  if (/coupure|cut|outage|rouge|red|shedding/.test(s) && !/risque|risk/.test(s)) return 3;
  if (/risque|risk|orange|tendu|tight|tension|alert|warning/.test(s)) return 2;
  if (/faible emission|co2|decarbon|low.?carbon|low emission/.test(s)) return 0;
  if (/normal|vert|green|ok/.test(s)) return 1;
  return null;
};

export const worst = (list) => list.reduce((w, l) => (l !== null && l !== undefined && (w === null || l > w) ? l : w), null);

// 24 hourly levels from attributes named by hour: h0…h23 (ecowatt) or a forecast map {"00 h": 1} (MyElectricalData).
export const hoursFromAttributes = (attrs = {}) => {
  const out = Array(24).fill(null);
  let found = false;
  for (let h = 0; h < 24; h++) {
    if (`h${h}` in attrs) {
      out[h] = levelOf(attrs[`h${h}`]);
      found = true;
    }
  }
  const fc = attrs.forecast;
  if (fc && typeof fc === "object" && !Array.isArray(fc)) {
    for (const [k, v] of Object.entries(fc)) {
      const h = parseInt(k, 10);
      if (h >= 0 && h < 24) {
        out[h] = levelOf(v);
        found = true;
      }
    }
  }
  return found ? out : null;
};

// Japan (でんき予報, the éCO2mix integration): the level of a utilization rate in %, from TEPCO's thresholds
// (below 92 % normal, from 92 % tight, from 97 % very tight); the card's levels 1, 2 and 3.
export const jpLevel = (pct) => {
  const n = jpNum(pct);
  return n === null ? null : n < 92 ? 1 : n < 97 ? 2 : 3;
};

// A number, or null for what is not one (null, "", "unknown": Number(null) would be 0).
export const jpNum = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// The 24 utilization rates (%) of the day starting at `date` (ms) from the `hourly` attribute of jp_utilization,
// each hour placed by its ISO start in local time (not by its index), others ignored: an hour already published
// (actual) gives its utilization, else demand over supply; an hour to come, its forecast over supply.
// Rounded to 1 decimal, null when unknown (no supply); null when the day has no hour at all.
export const jpRates = (hourly, date) => {
  if (!Array.isArray(hourly)) return null;
  const out = Array(24).fill(null);
  let found = false;
  for (const e of hourly) {
    const at = parseTime(e?.start);
    if (at === null || startOfDay(at) !== date) continue;
    const supply = jpNum(e.supply);
    const ratio = (v) => (jpNum(v) !== null && supply ? Math.round((jpNum(v) / supply) * 1000) / 10 : null);
    const rate = e.actual ? (jpNum(e.utilization) ?? ratio(e.demand)) : ratio(e.forecast);
    out[new Date(at).getHours()] = rate === null ? null : Math.round(rate * 10) / 10;
    found = true;
  }
  return found && out.some((r) => r !== null) ? out : null;
};

// The zones of the éCO2mix integration with their sensors, grouped by device (never by entity id, which follows the
// language of Home Assistant): [{ area, utilization, peak, tomorrow }] (entity ids), by area name.
export const jpZones = (hass, entries) => {
  const by = new Map();
  for (const e of entries) {
    if (e.platform !== "eco2mix" || domainOf(e.entity_id) !== "sensor") continue;
    const slot = { jp_utilization: "utilization", jp_peak_utilization: "peak", jp_tomorrow_peak_utilization: "tomorrow" }[e.translation_key];
    if (!slot) continue;
    const key = e.device_id ?? "";
    if (!by.has(key)) by.set(key, {});
    by.get(key)[slot] ??= e.entity_id;
  }
  return [...by.values()]
    .filter((z) => z.utilization)
    .map((z) => ({ ...z, area: String(hass.states[z.utilization]?.attributes?.area ?? "").toLowerCase() }))
    .sort((a, b) => (a.area < b.area ? -1 : a.area > b.area ? 1 : a.utilization < b.utilization ? -1 : 1));
};

// The value of the `source` option that shows Japan: the card never switches to it on its own.
export const JP_SOURCE = "denki_yoho";

export const _cache = new WeakMap();

// The day sensors (and hourly sensors and calendar) of the configuration, else of the supported integrations; those of
// Japan with `source: denki_yoho` alone.
// Returns { days: [{ date, entity, level, hours }], hourly: [{ entity, at }], calendar, now, source }.
export const resolve = (hass, config) => {
  const key = `${JSON.stringify(config.days ?? null)}|${config.now ?? ""}|${config.calendar ?? ""}|${config.source ?? ""}|${config.area ?? ""}`;
  let per = _cache.get(hass.entities);
  if (!per) _cache.set(hass.entities, (per = new Map()));
  const sig = `${key}|${Object.keys(hass.states).length}`;
  if (per.has(sig)) return per.get(sig);
  const today = startOfDay(Date.now());
  const days = [];
  const hourly = [];
  const japan = config.source === JP_SOURCE;
  let calendar = (!japan && config.calendar) || null;
  let source = null;
  let jp = null;
  const entries = Object.values(hass.entities || {});
  if (japan) {
    // Japan (でんき予報, éCO2mix): the zone asked for by `area`, else the first one.
    const want = String(config.area ?? "").trim().toLowerCase();
    const zones = jpZones(hass, entries);
    const zone = want ? zones.find((z) => z.area === want) : zones[0];
    if (zone) {
      jp = { area: zone.area, utilization: zone.utilization, peak: zone.peak ?? null, tomorrow: zone.tomorrow ?? null };
      days.push({ index: 0, entity: zone.utilization });
      if (zone.tomorrow) days.push({ index: 1, entity: zone.tomorrow });
      source = "eco2mix_jp";
    }
  } else if (config.days) {
    asList(config.days).forEach((d, i) => {
      const entity = typeof d === "string" ? d : d?.entity;
      if (entity) days.push({ index: i, entity, attribute: d?.attribute });
    });
    source = "config";
  } else {
    // My EcoWatt by RTE: sensors whose period is a day, or an hour; and its calendar of tight hours.
    for (const e of entries.filter((x) => x.platform === "rte_ecowatt")) {
      const s = hass.states[e.entity_id];
      if (domainOf(e.entity_id) === "calendar") calendar ??= e.entity_id;
      if (domainOf(e.entity_id) !== "sensor" || !s) continue;
      const start = parseTime(s.attributes.period_start);
      const end = parseTime(s.attributes.period_end);
      if (start !== null && end !== null && end - start <= 3.6e6 + 1000) hourly.push({ entity: e.entity_id, at: start });
      else if (start !== null && end !== null) days.push({ index: Math.round((startOfDay(start) - today) / DAY_MS), entity: e.entity_id });
      else if (/level_now|_now$/.test(keyText(e, hass))) hourly.push({ entity: e.entity_id, at: null });
    }
    if (days.length) source = "rte_ecowatt";
    // ecowatt (adetante): sensor.ecowatt_day_<n>, its hours in h0…h23.
    if (!days.length) {
      for (const e of entries.filter((x) => x.platform === "ecowatt" && domainOf(x.entity_id) === "sensor")) {
        const m = /_(?:day_|j)(\d)$/.exec(e.entity_id);
        // A renamed entity: its name says the day (Aujourd'hui, Demain, J+2, J+3).
        const name = String(hass.states[e.entity_id]?.attributes?.friendly_name || e.original_name || "");
        const byName = /aujourd|today/i.test(name) ? 0 : /demain|tomorrow/i.test(name) ? 1 : /j\s*\+\s*(\d)/i.exec(name)?.[1];
        const index = m ? Number(m[1]) : byName === undefined ? null : Number(byName);
        if (index !== null && !days.some((d) => d.index === index)) days.push({ index, entity: e.entity_id });
      }
      if (days.length) source = "ecowatt";
    }
    // MyElectricalData (MQTT): sensor …ecowatt_j0 / j1 / j2, its hours in `forecast`.
    if (!days.length) {
      for (const e of entries.filter((x) => domainOf(x.entity_id) === "sensor")) {
        const m = /ecowatt_j(\d)$/.exec(e.entity_id);
        if (m) days.push({ index: Number(m[1]), entity: e.entity_id });
      }
      if (days.length) source = "myelectricaldata";
    }
  }
  days.sort((a, b) => a.index - b.index);
  const out = { days, hourly, calendar, now: (!japan && config.now) || null, source, jp };
  per.set(sig, out);
  return out;
};
