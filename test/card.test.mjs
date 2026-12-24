import assert from "node:assert/strict";
import { test } from "node:test";
import { EVENTS, mockData, NOW } from "../scripts/mock-states.mjs";
import { load } from "./load.mjs";

const ew = load({ names: ["ewIsNight", "levelOf", "hoursFromAttributes", "resolve", "STRINGS", "LANGUAGES", "jpLevel", "jpRates", "JP_LABEL_KEYS"] });
const EcoWattCard = ew.element("ecowatt-card");
const EcoWattMiniCard = ew.element("ecowatt-mini-card");
// Objects from the sandbox have the sandbox's prototypes: compared as plain JSON.
const same = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), msg);

const makeHass = (variant = "default", { language = "en", data } = {}) => {
  const d = data ?? mockData(variant);
  const calls = [];
  return {
    calls,
    ...d,
    language,
    locale: { language },
    callService: (...a) => calls.push(a),
    callApi: async (method, path) => {
      calls.push(["api", method, path]);
      return structuredClone(d.api.calendars);
    },
  };
};

const mount = async (config = {}, variant = "default", Card = EcoWattCard, opts = {}) => {
  const card = new Card();
  card._connected = true;
  card.setConfig(config);
  const hass = makeHass(variant, opts);
  card.hass = hass;
  card.connectedCallback();
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  // Intl puts thin and narrow no-break spaces in times and ranges ("8 – 9 AM"): plain spaces for the assertions.
  return { card, hass, html: () => card.shadowRoot.innerHTML.replace(/[\u2009\u202f\u00a0]/g, " ") };
};

const click = (card, dataset) => card._onClick({ composedPath: () => [{ dataset }], stopPropagation() {}, detail: 1 });

test("levels: numbers, the colours of ecowatt and MyElectricalData, the sentences of My EcoWatt by RTE", () => {
  same(
    [1, 2, 3, 0, "1", "Vert", "Orange", "Rouge", "Situation normale", "Risques de coupures d'électricité", "Coupures d'électricité programmées"].map(ew.levelOf),
    [1, 2, 3, 0, 1, 1, 2, 3, 1, 2, 3],
  );
  assert.equal(ew.levelOf("Situation normale - Electricité faible émission de CO2"), 0);
  assert.equal(ew.levelOf("Coupure d'électricité en cours"), 3);
  assert.equal(ew.levelOf("unknown"), null);
  assert.equal(ew.levelOf(7), null);
});

test("hours from attributes: h0…h23 (ecowatt) and a forecast map (MyElectricalData)", () => {
  const a = ew.hoursFromAttributes({ h0: "Vert", h8: "Orange", h19: "Rouge" });
  assert.equal(a[0], 1);
  assert.equal(a[8], 2);
  assert.equal(a[19], 3);
  assert.equal(a[1], null);
  const b = ew.hoursFromAttributes({ forecast: { "00 h": 1, "18 h": 2 } });
  assert.equal(b[18], 2);
  assert.equal(ew.hoursFromAttributes({ friendly_name: "x" }), null);
});

test("My EcoWatt by RTE: day sensors by their period, the hourly sensor and the calendar are discovered", () => {
  const m = ew.resolve(makeHass(), {});
  assert.equal(m.source, "rte_ecowatt");
  same(
    m.days.map((d) => [d.index, d.entity]),
    [
      [0, "sensor.ecowatt_niveau_aujourd_hui"],
      [1, "sensor.ecowatt_niveau_demain"],
      [2, "sensor.ecowatt_niveau_dans_2_jours"],
      [3, "sensor.ecowatt_niveau_dans_3_jours"],
    ],
  );
  same(
    m.hourly.map((h) => h.entity),
    ["sensor.ecowatt_niveau_maintenant"],
  );
  assert.equal(m.calendar, "calendar.ecowatt_niveau_degrade");
});

test("the ecowatt integration and MyElectricalData are discovered by their day sensors", () => {
  const states = {};
  const entities = {};
  for (let i = 0; i < 4; i++) {
    const id = `sensor.ecowatt_day_${i}`;
    entities[id] = { entity_id: id, platform: "ecowatt" };
    states[id] = { entity_id: id, state: "Vert", attributes: { h0: "Vert", h9: i === 1 ? "Orange" : "Vert" } };
  }
  const m = ew.resolve({ states, entities, devices: {} }, {});
  assert.equal(m.source, "ecowatt");
  assert.equal(m.days.length, 4);
  const states2 = { "sensor.myelectricaldata_ecowatt_j1": { state: "2", attributes: {} }, "sensor.myelectricaldata_ecowatt_j0": { state: "1", attributes: {} } };
  const entities2 = {
    "sensor.myelectricaldata_ecowatt_j0": { entity_id: "sensor.myelectricaldata_ecowatt_j0", platform: "mqtt" },
    "sensor.myelectricaldata_ecowatt_j1": { entity_id: "sensor.myelectricaldata_ecowatt_j1", platform: "mqtt" },
  };
  const m2 = ew.resolve({ states: states2, entities: entities2, devices: {} }, {});
  assert.equal(m2.source, "myelectricaldata");
  same(
    m2.days.map((d) => d.index),
    [0, 1],
  );
});

test("the calendar's tight periods become tomorrow's tight hours; today is normal all day", async () => {
  const { card, hass } = await mount();
  assert.ok(hass.calls.some((c) => c[0] === "api" && c[2].startsWith("calendars/calendar.ecowatt_niveau_degrade?start=")));
  const days = card._days(card._resolve());
  assert.equal(days[0].hours.every((l) => l === 1), true);
  same(
    days[1].hours.map((l, h) => (l >= 2 ? h : null)).filter((h) => h !== null),
    [8, 18, 19],
  );
  assert.equal(days[3].level, 0);
  assert.equal(EVENTS.length, 2);
});

test("header chip, hero and lines: tight tomorrow, the next tight period", async () => {
  const { html } = await mount();
  const h = html();
  assert.match(h, /chip warn[^>]*>.*Tight tomorrow/s);
  // The pill right after the title (moved under the subtitle by _fitPill when it does not fit), in the header icon's colour.
  assert.match(h, /class="title-row"><div class="name">EcoWatt<\/div><span class="chip warn/);
  assert.match(h, /class="type-icon warn"/);
  assert.match(h, /class="big verdict ok"><b>Normal</);
  assert.match(h, /Tomorrow: tight 8 – 9 AM, 6 – 8 PM/);
  assert.match(h, /Next tight period tomorrow 8:00 AM/);
  // 24 hours a day for the 4 days, the current one marked; the dial shows today's 24 hours.
  assert.equal((h.match(/class="hour /g) || []).length, 96);
  assert.equal((h.match(/class="seg /g) || []).length, 24);
  assert.equal((h.match(/class="hour ok now"/g) || []).length, 1);
});

test("tight now and power cuts now: the dial, the chip and the current hour say it", async () => {
  const tight = (await mount({}, "tight")).html();
  assert.match(tight, /chip warn[^>]*>.*Tight today/s);
  assert.match(tight, /class="core warn"/);
  assert.match(tight, /Tight grid now: save power/);
  assert.match(tight, /class="hour warn now"/);
  const cut = (await mount({}, "cut")).html();
  assert.match(cut, /chip crit[^>]*>.*Cuts today/s);
  assert.match(cut, /class="core crit"/);
  assert.match(cut, /Today: cuts 9 – 10 AM/);
  assert.match(cut, /Power cuts now/);
});

test("a tight day whose hours are not published yet says so", async () => {
  const data = mockData("default");
  data.api.calendars = [];
  const { html } = await mount({}, "default", EcoWattCard, { data });
  assert.match(html(), /Tight hours not published yet/);
});

test("options: rows hidden, the forecast folded, and a click elsewhere folds it back", async () => {
  const days = (await mount({ show_days: false })).html();
  assert.equal((days.match(/class="hour /g) || []).length, 48);
  const hours = (await mount({ show_hours: false })).html();
  assert.equal((hours.match(/class="hour /g) || []).length, 48);
  assert.doesNotMatch(hours, /class="dname today/);
  const { card, html } = await mount({ collapsed: ["forecast"] });
  assert.equal((html().match(/class="hour /g) || []).length, 0);
  click(card, { action: "toggle_section", section: "forecast" });
  assert.equal((html().match(/class="hour /g) || []).length, 96);
  card._outside.tap({ composedPath: () => [] });
  assert.equal((html().match(/class="hour /g) || []).length, 0);
});

test("an hour opens the day's sensor (more-info)", async () => {
  const { card } = await mount();
  click(card, { entity: "sensor.ecowatt_niveau_demain", hour: "8" });
  assert.equal(card.events.at(-1).type, "hass-more-info");
  assert.equal(card.events.at(-1).detail.entityId, "sensor.ecowatt_niveau_demain");
});

test("mini card: the dial and the lines; the detail button shows the full card", async () => {
  const { card, html } = await mount({}, "default", EcoWattMiniCard);
  assert.match(html(), /content mini/);
  assert.match(html(), /class="dial clickable"/);
  assert.match(html(), /Tomorrow: tight 8 – 9 AM, 6 – 8 PM/);
  // Today is normal and tomorrow tight: the strip shows tomorrow.
  assert.match(html(), /mini-strip" role="img" aria-label="Tomorrow"/);
  click(card, { action: "zoom" });
  assert.match(html(), /FORECAST|section-title/);
  card._unzoom.tap({ composedPath: () => [] });
  assert.match(html(), /content mini/);
});

test("nothing found: a clear message instead of an empty card", async () => {
  const card = new EcoWattCard();
  card.setConfig({});
  card.hass = { states: {}, entities: {}, devices: {}, language: "en" };
  assert.match(card.shadowRoot.innerHTML, /No EcoWatt sensor found/);
});

test("configured day sensors are used as given", async () => {
  const { card } = await mount({ days: ["sensor.ecowatt_niveau_demain"] });
  const m = card._resolve();
  assert.equal(m.source, "config");
  same(
    m.days.map((d) => d.entity),
    ["sensor.ecowatt_niveau_demain"],
  );
});

test("French: day names, levels and hours in the card's language", async () => {
  const { html } = await mount({ language: "fr" });
  assert.match(html(), /Tendu demain/);
  assert.match(html(), /Demain : tendu/);
});

test("every language has every text, with the same placeholders as English", () => {
  const en = ew.STRINGS.en;
  const ph = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const [l, table] of Object.entries(ew.STRINGS)) {
    assert.deepEqual(Object.keys(table).sort(), Object.keys(en).sort(), l);
    for (const k of Object.keys(en)) assert.deepEqual(ph(table[k]), ph(en[k]), `${l}.${k}`);
  }
  assert.equal(ew.LANGUAGES.length, Object.keys(ew.STRINGS).length);
});

test("visual editor: options at their default are left out of the YAML; the mini editor adds the detail button", () => {
  const Editor = ew.element("ecowatt-card-editor");
  const MiniEditor = ew.element("ecowatt-mini-card-editor");
  const doc = ew.window.document;
  const create = doc.createElement;
  let form;
  doc.createElement = (tag) => (form = { tag, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } });
  try {
    const ed = new Editor();
    let out;
    ed.dispatchEvent = (ev) => {
      out = ev.detail.config;
    };
    ed.setConfig({ type: "custom:ecowatt-card" });
    ed.hass = makeHass();
    assert.equal(form.tag, "ha-form");
    assert.ok(form.schema.some((s) => s.name === "days"));
    assert.ok(form.schema.some((s) => s.name === "collapsed"));
    form.listeners["value-changed"]({ stopPropagation() {}, detail: { value: { type: "custom:ecowatt-card", show_days: true, show_hours: false, title: "" } } });
    same(out, { type: "custom:ecowatt-card", show_hours: false });
  } finally {
    doc.createElement = create;
  }
  assert.ok(MiniEditor.toggles.some(([n]) => n === "zoom"));
  assert.ok(Editor.toggles.every(([n]) => MiniEditor.toggles.some(([m]) => m === n)));
});

test("every clickable element can be reached and used from the keyboard", async () => {
  const { html } = await mount();
  const h = html();
  for (const m of h.matchAll(/<(div|span)[^>]*data-(entity|action)=[^>]*>/g)) {
    assert.match(m[0], /role="button"/, m[0]);
    assert.match(m[0], /tabindex="0"/, m[0]);
  }
  assert.ok(NOW > 0);
});

test("My EcoWatt by RTE as set up by default: today's sensor and the calendar give the 4 days", async () => {
  const data = mockData();
  for (const id of ["sensor.ecowatt_niveau_demain", "sensor.ecowatt_niveau_dans_2_jours", "sensor.ecowatt_niveau_dans_3_jours"]) {
    delete data.states[id];
    delete data.entities[id];
  }
  const card = new EcoWattCard();
  card._connected = true;
  card.setConfig({});
  card.hass = makeHass("default", { data });
  card.connectedCallback();
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  const h = card.shadowRoot.innerHTML.replace(/[   ]/g, " ");
  assert.equal((h.match(/class="hour /g) || []).length, 96);
  assert.match(h, /Tomorrow: tight 8 – 9 AM, 6 – 8 PM/);
  assert.match(h, /chip warn[^>]*>.*Tight tomorrow/s);
});

test("ecowatt with renamed entities: the day comes from the name", () => {
  const states = {};
  const entities = {};
  ["Ecowatt Aujourd'hui", "Ecowatt Demain", "Ecowatt J+2", "Ecowatt J+3"].forEach((name, i) => {
    const id = `sensor.signal_${i}`;
    entities[id] = { entity_id: id, platform: "ecowatt" };
    states[id] = { entity_id: id, state: "Vert", attributes: { friendly_name: name, h0: "Vert" } };
  });
  const m = ew.resolve({ states, entities }, {});
  assert.equal(m.source, "ecowatt");
  same(
    m.days.map((d) => [d.index, d.entity]),
    [
      [0, "sensor.signal_0"],
      [1, "sensor.signal_1"],
      [2, "sensor.signal_2"],
      [3, "sensor.signal_3"],
    ],
  );
});

test("the legend names only the levels shown; the next days still come from the calendar without the hours", async () => {
  const noDays = (await mount({ show_days: false })).html();
  assert.doesNotMatch(noDays, /<i><\/i>Low-carbon/);
  assert.match(noDays, /<i><\/i>Tight/);
  const data = mockData();
  for (const id of ["sensor.ecowatt_niveau_demain", "sensor.ecowatt_niveau_dans_2_jours", "sensor.ecowatt_niveau_dans_3_jours"]) {
    delete data.states[id];
    delete data.entities[id];
  }
  const card = new EcoWattCard();
  card._connected = true;
  card.setConfig({ show_hours: false });
  card.hass = makeHass("default", { data });
  card.connectedCallback();
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal((card.shadowRoot.innerHTML.match(/class="hour /g) || []).length, 48);
});

test("night picture: forced, else the dark theme alone", () => {
  const h = (sun, dark) => ({ states: sun ? { "sun.sun": { state: sun } } : {}, themes: { darkMode: dark } });
  assert.equal(ew.ewIsNight(h("below_horizon", false), {}), false, "light theme after sunset: day");
  assert.equal(ew.ewIsNight(h("below_horizon", true), {}), true);
  assert.equal(ew.ewIsNight(h("above_horizon", true), {}), true, "dark theme while the sun is up: night");
  assert.equal(ew.ewIsNight(h("above_horizon", false), {}), false, "light theme while the sun is up: day");
  assert.equal(ew.ewIsNight(h("unknown", true), {}), true);
  assert.equal(ew.ewIsNight(h(null, false), {}), false);
  assert.equal(ew.ewIsNight(h("above_horizon", true), { illustration_theme: "day" }), false);
  assert.equal(ew.ewIsNight(h("above_horizon", false), { illustration_theme: "night" }), true);
});

test("review: an all-day calendar event is read at local midnight, a stale calendar answer is dropped, object days stay YAML-only", async () => {
  const { card, hass } = await mount();
  // Date-only values are local days (the tests run in UTC; the parse must not be Date.parse's UTC reading elsewhere).
  const local = new ew.window.Date(2026, 10, 20).getTime();
  const { parseTime } = load({ names: ["parseTime"] });
  assert.equal(parseTime("2026-11-20"), local);
  // An answer whose request is no longer the current one does not replace the events.
  let release;
  hass.callApi = () => new Promise((r) => (release = r));
  card._fetchCalendar(true);
  const kept = card._events;
  card._calKey = "other";
  release([{ start: { dateTime: "x" }, end: { dateTime: "y" } }]);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(card._events, kept);
  const Editor = ew.element("ecowatt-card-editor");
  const ed = new Editor();
  ed._hass = hass;
  ed._config = { days: [{ entity: "sensor.a", attribute: "hours" }] };
  assert.equal(ed._schema().some((f) => f.name === "days"), false);
  ed._config = { days: ["sensor.a"] };
  assert.equal(ed._schema().some((f) => f.name === "days"), true);
});

test("visual editor: schema and labels set again once the language's translations are in", () => {
  const Editor = ew.element("ecowatt-card-editor");
  const doc = ew.window.document;
  const create = doc.createElement;
  let form;
  doc.createElement = (tag) => (form = { tag, addEventListener() {} });
  // Until its file has loaded, a language reads the English texts (scripts/i18n-split.mjs).
  const fr = { ...ew.STRINGS.fr };
  for (const k of Object.keys(fr)) ew.STRINGS.fr[k] = ew.STRINGS.en[k];
  try {
    const ed = new Editor();
    const config = { type: "custom:ecowatt-card", language: "fr" };
    ed.setConfig(config);
    ed.hass = makeHass();
    const [schema, label] = [form.schema, form.computeLabel];
    assert.equal(label({ name: "language" }), ew.STRINGS.en.language);
    Object.assign(ew.STRINGS.fr, fr);
    // The redraw the translations loader asks for once the file is in.
    ed.setConfig(config);
    assert.notEqual(form.schema, schema);
    assert.notEqual(form.computeLabel, label);
    assert.ok(JSON.stringify(form.schema).includes(JSON.stringify(fr.lang_auto)));
    assert.equal(form.computeLabel({ name: "language" }), fr.language);
  } finally {
    doc.createElement = create;
    Object.assign(ew.STRINGS.fr, fr);
  }
});

test("charter: no filled button — an outline on a see-through face, at rest and active, the popup's too", async () => {
  for (const Card of [EcoWattCard, EcoWattMiniCard]) {
    const { html } = await mount({}, "default", Card);
    const css = [...html().matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
    for (const [, sel, body] of css.matchAll(/([^{}]*\.(?:btn|preset)\b[^{}]*)\{([^}]*)\}/g)) {
      if (/:hover/.test(sel)) continue;
      const bg = body.match(/background(?:-color)?:\s*([^;]+)/);
      if (bg) assert.equal(bg[1].trim(), "transparent", `${sel.trim()} is filled: ${bg[1]}`);
    }
    const btn = css.match(/\.btn \{([^}]*)\}/)[1];
    assert.match(btn, /border: 1px solid color-mix\(in srgb, var\(--primary-text-color, #212121\) 18%, transparent\)/);
    assert.match(btn, /border-radius: 18px/);
    assert.match(css, /\.btn\.primary \{ border-color: color-mix\(in srgb, var\(--ew-accent\) 60%, transparent\)/);
    if (/\.tile \{/.test(css)) assert.match(css, /\.tile \{[^}]*border-radius: 10px/);
  }
});

// ---------------------------------------------------------------------------
// Japan (でんき予報, éCO2mix): sensors found by platform and translation key, rates in %
// ---------------------------------------------------------------------------
const JP_DAY = Date.parse("2026-11-16T00:00:00Z");
// Hours up to 08:00 are published (actual), the current one (09:00) and the next ones are forecasts; 17:00 is the peak.
const jpHour = (h) =>
  h < 9
    ? { actual: true, utilization: 80, demand: 40000, forecast: 40000, supply: 50000 }
    : { actual: false, utilization: null, demand: null, forecast: h === 17 ? 46500 : 43500, supply: 50000 };
const jpHourly = (fn = jpHour) => Array.from({ length: 24 }, (_, h) => ({ start: new Date(JP_DAY + h * 3.6e6).toISOString(), ...fn(h) }));

// Entity ids in French on purpose (and without the translation keys): only the platform and the translation key identify the sensors.
const NAMES = { jp_utilization: "taux_d_utilisation", jp_supply: "capacite", jp_peak_utilization: "taux_a_la_pointe", jp_tomorrow_peak_utilization: "pointe_demain" };
const jpData = (zones = [{}]) => {
  const states = {};
  const entities = {};
  const devices = {};
  zones.forEach((z, i) => {
    const area = z.area ?? "tokyo";
    const device = z.device ?? `dev_${area}`;
    devices[device] = { id: device, name: `Zone ${area}` };
    const add = (key, state, attributes = {}) => {
      const id = `sensor.${area}_${NAMES[key]}_${i}`;
      entities[id] = { entity_id: id, platform: "eco2mix", translation_key: key, device_id: device };
      states[id] = { entity_id: id, state: String(state), attributes, last_changed: "2026-11-16T08:00:00Z", last_updated: "2026-11-16T08:00:00Z" };
    };
    add("jp_utilization", z.now ?? 84, { area, csv_updated: z.csv ?? "2026-11-16T18:00:00+09:00", hourly: "hourly" in z ? z.hourly : jpHourly() });
    add("jp_supply", 50000, { area });
    if (z.peak !== null) add("jp_peak_utilization", z.peak ?? 89, { area, peak_utilization_slot: z.slot === undefined ? "17:00〜18:00" : z.slot });
    if (z.tomorrow !== null) add("jp_tomorrow_peak_utilization", z.tomorrow ?? "unknown", { area, tomorrow_peak_utilization_date: "2026-11-17", tomorrow_peak_utilization_slot: z.tslot ?? null });
  });
  return { states, entities, devices, areas: {}, api: { calendars: [] }, ws: {}, subs: {} };
};
// The option that chooses Japan.
const JP = { source: "denki_yoho" };
const jpMount = (zones, config = {}, Card = EcoWattCard, opts = {}) => mount({ ...JP, ...config }, "default", Card, { data: jpData(zones), ...opts });
// The text of the card, without its styles.
const textOf = (html) => html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/ew-moon-cut/g, "");

test("Japan: the sensors are found by platform and translation key, grouped by device, whatever their entity ids", () => {
  const m = ew.resolve(makeHass("default", { data: jpData() }), JP);
  assert.equal(m.source, "eco2mix_jp");
  assert.equal(m.jp.area, "tokyo");
  assert.equal(m.jp.utilization, "sensor.tokyo_taux_d_utilisation_0");
  assert.equal(m.jp.peak, "sensor.tokyo_taux_a_la_pointe_0");
  assert.equal(m.jp.tomorrow, "sensor.tokyo_pointe_demain_0");
  same(m.days.map((d) => [d.index, d.entity]), [[0, m.jp.utilization], [1, m.jp.tomorrow]]);
  // An entity whose id looks like a sensor of the integration but whose translation key is another is not taken.
  const decoy = jpData();
  decoy.entities["sensor.aaa_jp_utilization"] = { entity_id: "sensor.aaa_jp_utilization", platform: "eco2mix", translation_key: "jp_supply", device_id: "dev_aaa" };
  decoy.states["sensor.aaa_jp_utilization"] = { entity_id: "sensor.aaa_jp_utilization", state: "1", attributes: { area: "aaa" } };
  assert.equal(ew.resolve(makeHass("default", { data: decoy }), JP).jp.area, "tokyo");
  // Another platform with the same translation key is not taken.
  const data = jpData();
  for (const e of Object.values(data.entities)) e.platform = "other";
  assert.equal(ew.resolve(makeHass("default", { data }), JP).source, null);
});

test("Japan: several zones, the `area` option picks one, else the first by name", () => {
  const zones = [{ area: "tokyo" }, { area: "kansai", now: 70 }];
  const hass = makeHass("default", { data: jpData(zones) });
  assert.equal(ew.resolve(hass, JP).jp.area, "kansai");
  assert.equal(ew.resolve(hass, { ...JP, area: "tokyo" }).jp.area, "tokyo");
  assert.equal(ew.resolve(hass, { ...JP, area: " Tokyo " }).jp.area, "tokyo");
  assert.equal(ew.resolve(hass, { ...JP, area: "tokyo" }).jp.utilization, "sensor.tokyo_taux_d_utilisation_0");
  assert.equal(ew.resolve(hass, { ...JP, area: "kyushu" }).source, null);
});

test("Japan: only with `source: denki_yoho`, never on its own; the French options are then ignored", async () => {
  const hass = makeHass("default", { data: jpData() });
  for (const config of [{}, { source: "ecowatt" }, { area: "tokyo" }]) {
    const m = ew.resolve(hass, config);
    assert.equal(m.source, null);
    assert.equal(m.jp, null);
    same(m.days, []);
  }
  assert.match((await mount({}, "default", EcoWattCard, { data: jpData() })).html(), /No EcoWatt sensor found/);
  const jp = ew.resolve(hass, { ...JP, days: ["sensor.a"], now: "sensor.b", calendar: "calendar.c" });
  assert.equal(jp.source, "eco2mix_jp");
  same([jp.now, jp.calendar], [null, null]);
  // France with its sensors: unchanged by default; asked for Japan without its sensors, the card says so.
  assert.equal(ew.resolve(makeHass(), {}).source, "rte_ecowatt");
  assert.equal(ew.resolve(makeHass(), JP).source, null);
  assert.match((await mount(JP)).html(), /No でんき予報 sensor found/);
});

test("Japan: TEPCO thresholds are 92 and 97 %", () => {
  same([91.9, 92, 96.9, 97, 0, 120, "93"].map(ew.jpLevel), [1, 2, 2, 3, 1, 3, 2]);
  same([null, undefined, "", NaN, "unknown"].map(ew.jpLevel), [null, null, null, null, null]);
});

test("Japan: the rate of an hour is the published one, else demand over supply; a future hour is forecast over supply", () => {
  const day = JP_DAY;
  const at = (h, extra) => ({ start: new Date(day + h * 3.6e6).toISOString(), ...extra });
  const r = ew.jpRates(
    [
      at(1, { actual: true, utilization: 88, demand: 1, forecast: 1, supply: 100 }),
      at(2, { actual: true, utilization: null, demand: 33390, forecast: 1, supply: 46970 }),
      at(3, { actual: false, utilization: 50, demand: 1, forecast: 39390, supply: 46970 }),
      at(4, { actual: false, forecast: 50, supply: 0 }),
      at(5, { actual: false, forecast: 50, supply: null }),
      at(6, { actual: true, utilization: null, demand: null, supply: 100 }),
      // 06:00 tomorrow and an unreadable time: left out.
      at(30, { actual: false, forecast: 99, supply: 100 }),
      { start: "garbage", actual: false, forecast: 99, supply: 100 },
    ],
    day,
  );
  assert.equal(r.length, 24);
  assert.equal(r[1], 88);
  assert.equal(r[2], 71.1);
  assert.equal(r[3], 83.9);
  assert.equal(r[4], null);
  assert.equal(r[5], null);
  assert.equal(r[6], null);
  assert.equal(r.filter((x) => x === 99).length, 0);
  assert.equal(ew.jpRates(null, day), null);
  assert.equal(ew.jpRates([], day), null);
  assert.equal(ew.jpRates([at(4, { actual: false, forecast: 50, supply: 0 })], day), null);
});

test("Japan: an hour goes where its ISO start says (in local time), not where its index is", () => {
  // 09:00 +09:00 is 00:00 UTC, the local time of the tests.
  const r = ew.jpRates([{ start: "2026-11-16T09:00:00+09:00", actual: true, utilization: 77 }, { start: "2026-11-16T00:00:00+09:00", actual: true, utilization: 66 }], JP_DAY);
  assert.equal(r[0], 77);
  // 00:00 +09:00 is 15:00 UTC the day before: not today.
  assert.equal(r.filter((x) => x === 66).length, 0);
});

test("Japan: the hero, the lines and the hours show the rates (the card is otherwise the same)", async () => {
  const { html, card } = await jpMount([{ peak: 89, tomorrow: 94, tslot: "18:00〜19:00" }]);
  const h = html();
  assert.match(h, /class="big verdict ok"><b>Normal · 87 %<\/b>/);
  assert.match(h, /Today: normal, peak 89 % \(5 – 6 PM\)/);
  assert.match(h, /Tomorrow: tight grid, peak 94 % \(6 – 7 PM\)/);
  assert.match(h, /chip warn[^>]*>.*Tight tomorrow/s);
  // 24 hours a day, 2 days; the tooltip of an hour has its rate (the 17:00 hour is tight at 93 %), a published hour its own.
  assert.equal((h.match(/class="hour /g) || []).length, 48);
  assert.match(h, /title="5:00 PM · Tight · 93 %"/);
  assert.match(h, /title="9:00 AM · Normal · 87 %"/);
  assert.match(h, /title="1:00 AM · Normal · 80 %"/);
  assert.match(h, /Next tight period today 5:00 PM/);
  // Tomorrow's hours are not published: a strip at the peak's level, and its note.
  assert.match(h, /strip-note warn">Hours not published, peak 94 %</);
  assert.match(h, /data-entity="sensor.tokyo_pointe_demain_0" data-hour="3" title="3:00 AM · Tight"/);
  const days = card._days(card._resolve());
  assert.equal(days[0].level, 1);
  assert.equal(days[1].hours, null);
  assert.equal(days[1].level, 2);
});

test("Japan: the subtitle is the update time of the CSV", async () => {
  const { html } = await jpMount([{ csv: "2026-11-16T18:00:00+09:00" }]);
  assert.match(html(), /class="sub">Updated today 9:00 AM</);
  assert.doesNotMatch(html(), /RTE grid signal/);
});

test("Japan: tomorrow not published yet (unknown): no row for it, as for a day without a sensor", async () => {
  const { html, card } = await jpMount([{ tomorrow: "unknown" }]);
  const h = html();
  assert.equal((h.match(/class="hour /g) || []).length, 24);
  assert.doesNotMatch(textOf(h), /Tomorrow/);
  assert.equal(card._days(card._resolve())[1], undefined);
  // The sensor missing altogether is the same.
  const none = await jpMount([{ tomorrow: null }]);
  assert.equal((none.html().match(/class="hour /g) || []).length, 24);
  // A date other than tomorrow's (a stale sensor) is not shown either.
  const data = jpData([{ tomorrow: 95 }]);
  data.states["sensor.tokyo_pointe_demain_0"].attributes.tomorrow_peak_utilization_date = "2026-11-16";
  const stale = await mount(JP, "default", EcoWattCard, { data });
  assert.equal((stale.html().match(/class="hour /g) || []).length, 24);
});

test("Japan: a tight peak with every hour under 92 % keeps the hours' own levels and the day tight", async () => {
  const hourly = jpHourly(() => ({ actual: false, utilization: null, demand: null, forecast: 40000, supply: 50000 }));
  const { html, card } = await jpMount([{ hourly, peak: 94 }]);
  const days = card._days(card._resolve());
  assert.equal(days[0].level, 2);
  assert.equal(days[0].hours.every((l) => l === 1), true);
  const h = html();
  assert.match(h, /Today: tight grid, peak 94 % \(5 – 6 PM\)/);
  assert.match(h, /chip warn[^>]*>.*Tight today/s);
  // The hours are published: no "hours not published" note.
  assert.doesNotMatch(h, /Hours not published/);
  assert.equal((h.match(/class="hour ok/g) || []).length, 24);
});

test("Japan: the day's level is its peak's, else the worst hour; tight hours are listed with the peak", async () => {
  const { card, html } = await jpMount([{ peak: null }]);
  const day = card._days(card._resolve())[0];
  assert.equal(day.level, 2);
  assert.equal(day.peak, null);
  assert.match(html(), /Today: tight 5 – 6 PM</);
  const t = await jpMount([{ peak: 95 }]);
  assert.match(t.html(), /Today: tight 5 – 6 PM, peak 95 % \(5 – 6 PM\)/);
});

test("Japan: hourly null or without supply: no hours, the day keeps its peak's level", async () => {
  const { card, html } = await jpMount([{ hourly: null, peak: 94 }]);
  const days = card._days(card._resolve());
  assert.equal(days[0].hours, null);
  assert.equal(days[0].level, 2);
  assert.match(html(), /Hours not published, peak 94 %/);
  assert.match(html(), /class="big verdict warn"><b>Tight grid<\/b>/);
  const noSupply = jpHourly(() => ({ actual: false, forecast: 43500, supply: 0 }));
  const r = await jpMount([{ hourly: noSupply, peak: 80 }]);
  const d = r.card._days(r.card._resolve())[0];
  assert.equal(d.hours, null);
  assert.equal(d.level, 1);
});

test("Japan: the third level is Very tight, never power cuts", async () => {
  const hourly = jpHourly((h) => ({ actual: false, forecast: h === 17 || h === 18 ? 49000 : 43500, supply: 50000 }));
  const text = textOf((await jpMount([{ hourly, peak: 98, tomorrow: 99 }])).html());
  assert.doesNotMatch(text, /cut/i);
  assert.match(text, /Very tight today/);
  assert.match(text, /Today: very tight 5 – 7 PM, peak 98 %/);
  assert.match(text, /Tomorrow: very tight grid, peak 99 %/);
  assert.match(text, /Very tight period today 5:00 PM/);
  assert.match(text, /title="5:00 PM · Very tight · 98 %"/);
  assert.match(text, /<i><\/i>Very tight</);
  assert.match(text, /Hours not published, peak 99 %/);
  // The current hour at 98 %.
  const now = jpHourly((h) => ({ actual: false, forecast: h === 9 ? 49000 : 43500, supply: 50000 }));
  const cur = textOf((await jpMount([{ hourly: now, peak: 98 }])).html());
  assert.match(cur, /<b>Very tight grid · 98 %<\/b>/);
  assert.match(cur, /Grid very tight now/);
  // The other sources keep their own texts.
  assert.match(textOf((await mount({}, "cut")).html()), /Power cuts now/);
});

test("Japan: every text that names a cut has a Japanese version, without the word of a cut", () => {
  for (const k of ew.JP_LABEL_KEYS) assert.ok(`jp_${k}` in ew.STRINGS.en, k);
  const jp = (l) => Object.entries(ew.STRINGS[l]).filter(([k]) => k.startsWith("jp_")).map(([, v]) => v).join(" ");
  assert.doesNotMatch(jp("en"), /cut|outage/i);
  assert.doesNotMatch(jp("fr"), /coupure/i);
});

test("Japan: in French, and the mini card with the same data", async () => {
  const fr = textOf((await jpMount([{ peak: 98 }], { language: "fr" })).html());
  assert.match(fr, /Très tendu/);
  assert.doesNotMatch(fr, /oupure/);
  assert.match(fr, /Aujourd&#39;hui : .*pointe 98 %/);
  const mini = await jpMount([{ peak: 89, tomorrow: 94 }], {}, EcoWattMiniCard);
  assert.match(mini.html(), /content mini/);
  assert.match(mini.html(), /Today: normal, peak 89 %/);
  assert.match(mini.html(), /Tomorrow: tight grid, peak 94 %/);
  assert.match(mini.html(), /mini-strip" role="img" aria-label="Tomorrow"/);
});

test("Japan: the source is chosen in the visual editor, which then lists only Japan's options", () => {
  const Editor = ew.element("ecowatt-card-editor");
  const ed = new Editor();
  ed._hass = makeHass();
  const names = (config) => {
    ed._config = config;
    return ed._schema().map((f) => f.name);
  };
  const french = names({});
  assert.ok(french.includes("source") && french.includes("days") && !french.includes("area"));
  const japan = names(JP);
  assert.ok(japan.includes("source") && japan.includes("area"));
  assert.ok(!["days", "now", "calendar"].some((n) => japan.includes(n)));
  assert.equal(Editor.defaults.source, "ecowatt");
  assert.ok(ew.STRINGS.en.area_helper);
});

test("the dial: the rule that spreads its drawing leaves the icon of the level centred", async () => {
  for (const Card of [EcoWattCard, EcoWattMiniCard]) {
    const html = (await mount({}, "default", Card)).card.shadowRoot.innerHTML;
    assert.match(html, /<div class="core [^"]*"><svg class="icon/);
    assert.match(html, /\.dial > svg \{ position: absolute;/);
    assert.doesNotMatch(html, /\.dial svg \{/);
  }
});
