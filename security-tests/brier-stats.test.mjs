// Regression tests for Brier Stats (hoops/index.html): numbers and wording people have seen wrong before.
// Run: node --test brier-stats.test.mjs   (needs the dev dependency "jsdom"; HOOPS_INDEX=/path/to/other.html tests another copy)
// The page's real script runs in a stand-in browser with no network: nothing here can reach the cloud or VOTC Live.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const here = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.env.HOOPS_INDEX || path.join(here, "..", "hoops", "index.html");
const SRC = fs.readFileSync(FILE, "utf8");
const a = SRC.indexOf("<script>") + 8, b = SRC.lastIndexOf("</script>");

// The page without its script, then the script run by hand with the functions under test handed out at its end.
const NAMES = ["newGame", "replay", "result", "resultWords", "recordOf", "lastMeeting", "scorebookPayload", "seasonRow", "extrasOf", "digOf", "chainOf", "tripsOf",
  "gbPdf", "gbAll", "pubToday", "pubScore", "tryAgain", "Social", "S"];
const dom = new JSDOM(SRC.slice(0, a) + SRC.slice(b), { url: "http://localhost/hoops/", runScripts: "outside-only", pretendToBeVisual: true });
const w = dom.window;
w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
w.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
w.scrollTo = () => {};
w.fetch = () => Promise.reject(new Error("no network in the tests"));
w.HTMLCanvasElement.prototype.getContext = () => null;
w.eval(SRC.slice(a, b) + `\n;window.__t = {${NAMES.map(n => `${n}:typeof ${n} === "undefined" ? undefined : ${n}`).join(", ")}};`);
const t = w.__t;
after(() => w.close());
t.S.sync = true; t.S.role = "owner";

const kids = s => [0, 1, 2, 3, 4].map(i => ({ pid: s + i, num: String(i + 1), name: "Kid Number" + i, pos: "G", grade: "Sr", ht: "6-1" }));
function game(o = {}) {
  const g = t.newGame({ date: t.pubToday(-3), time: "19:00", team: "boys", opp: "Sample High", ha: "Home", event: "", ...o });
  g.us = kids("u"); g.them = kids("t"); let k = 0;
  g.add = (tm, type, x = {}) => { const e = { id: g.id + "-" + k++, at: 1.7e12 + k * 1000, tm, pid: tm[0] + "0", t: type, ...x }; g.ev.push(e); return e; };
  return g;
}
// Free throws only, so the score is exactly what's asked for.
function finalGame(us, them, o) {
  const g = game(o);
  for (let i = 0; i < us; i++) g.add("us", "FT", { m: true });
  for (let i = 0; i < them; i++) g.add("them", "FT", { m: true });
  for (let q = 1; q <= 4; q++) g.add("us", "PER", { pid: null, q });
  g.status = "final"; g.upd = 1; delete g.add; t.S.games[g.id] = g; return g;
}
const clear = () => { for (const k of Object.keys(t.S.games)) delete t.S.games[k]; };

test("a final the scorer signed off shows the official score everywhere, though the plays add up to another one", () => {
  clear();
  const g = finalGame(50, 51); g.rv = { s: "done", how: "accept", note: "one free throw missed in the book", us: 52, them: 51, at: 1 };
  const next = t.newGame({ date: t.pubToday(6), time: "19:00", team: "boys", opp: "Sample High", ha: "Home", event: "" }); t.S.games[next.id] = next;
  assert.equal(t.result(g), "W");
  assert.match(t.resultWords(g), /W 52-51/);
  assert.equal(t.recordOf(next), "1-0");
  assert.match(t.lastMeeting(next), /W 52-51/);
  const p = t.scorebookPayload(g); assert.deepEqual([p.gb, p.opp], [52, 51]);
  const row = t.seasonRow(g); assert.match(JSON.stringify(row), /"us":52,"them":51/);
  assert.equal(t.digOf(g, g).res, "W");
  const s = Object.values(t.Social.api.snap().games).find(x => x.gb != null); assert.deepEqual([s.gb, s.opp], [52, 51]);
});

test("without a signed-off difference the book's own score stands", () => {
  clear(); const g = finalGame(50, 51);
  assert.equal(t.result(g), "L"); assert.match(t.resultWords(g), /L 50-51/);
});

test("under review the board's last score shows, but a board left tied never turns a win into a loss", () => {
  clear(); const g = finalGame(51, 50); g.rv = { s: "open" }; g.bfin = { us: 50, them: 50 };
  assert.equal(t.result(g), "W"); assert.match(t.resultWords(g), /W 51-50/); assert.match(JSON.stringify(t.seasonRow(g)), /"us":51,"them":50/);
  g.bfin = { us: 52, them: 50 }; assert.match(t.resultWords(g), /W 52-50/);
});

test("a neutral-site game is never called a home game", () => {
  clear(); const g = finalGame(50, 41, { ha: "Neutral", event: "Holiday Classic" });
  assert.equal(Object.values(t.Social.api.snap().games)[0].home_away, "Neutral");
  const pg = t.gbPdf(g, t.gbAll(), null, null);
  assert.match(pg.name, / vs /); assert.doesNotMatch(pg.name, / at Greenbrier/);
  const words = Buffer.from(pg.bytes).toString("latin1");
  assert.match(words, /Neutral site/);
});

test("second-chance points and points off turnovers count only that trip", () => {
  clear(); const g = game();
  g.add("us", "FG", { p: 2, m: false }); g.add("us", "REB", { o: true }); g.add("us", "FG", { p: 2, m: true });       // 2 second-chance
  g.add("them", "TO"); g.add("us", "FG", { p: 3, m: true });                                                         // 3 off a turnover
  g.add("them", "FG", { p: 2, m: true });                                                                            // neither
  g.add("us", "FG", { p: 2, m: true });                                                                              // neither: a new trip
  g.add("us", "TO"); g.add("them", "FG", { p: 2, m: false }); g.add("them", "REB", { o: true }); g.add("them", "FG", { p: 2, m: true }); // 2, both kinds
  g.add("us", "FG", { p: 2, m: false }); g.add("them", "REB", { o: false }); g.add("them", "FG", { p: 3, m: true });  // neither
  // A trip that ends on made free throws doesn't carry on into the next ones.
  g.add("us", "FG", { p: 2, m: false }); g.add("us", "REB", { o: true }); g.add("us", "FT", { m: true });            // 1 second-chance
  g.add("them", "FG", { p: 2, m: true }); g.add("us", "FG", { p: 2, m: true });                                      // neither
  g.add("them", "TO"); g.add("us", "FT", { m: true }); g.add("them", "FG", { p: 2, m: true }); g.add("us", "FG", { p: 2, m: true }); // 1 off a turnover
  const x = t.extrasOf(g, t.replay(g));
  assert.deepEqual({ ...x.second }, { us: 3, them: 2 });
  assert.deepEqual({ ...x.offTo }, { us: 4, them: 2 });
  // The Stats tab counts them the same way.
  g.status = "final"; const c = t.chainOf(t.digOf(g, g)).pts, sum = (tm, k) => c.filter(p => p.tm === tm && p[k]).reduce((n, p) => n + p.n, 0);
  assert.deepEqual([sum("us", "sec"), sum("them", "sec"), sum("us", "to"), sum("them", "to")], [3, 2, 4, 2]);
});

test("the fan page and the score bug wait 10 s, 20 s, 40 s … up to 5 minutes between tries, and start over once through", () => {
  const real = w.setTimeout, waits = []; let go = null, runs = 0;
  w.setTimeout = (f, ms) => { waits.push(ms / 1000); go = f; return 0; };
  try {
    const again = t.tryAgain(() => { runs++; });
    for (let i = 0; i < 7; i++) { again.later(); go(); }
    assert.deepEqual(waits, [10, 20, 40, 80, 160, 300, 300]); assert.equal(runs, 7); assert.equal(again.n(), 7);
    again.ok(); again.later(); assert.equal(waits.at(-1), 10);
  } finally { w.setTimeout = real; }
});

test("the page carries the site's privacy links and the club's footer, shown on the fan page only", () => {
  const d = w.document, links = sel => [...d.querySelectorAll(sel + " a")].map(x => x.getAttribute("href"));
  assert.deepEqual(links(".sitenav"), ["https://votclive.com/privacy/", "https://votclive.com/terms/", "mailto:info@votclive.com"]);
  assert.deepEqual(links(".sitefoot nav"), ["https://votclive.com/privacy/", "https://votclive.com/terms/", "https://votclive.com/app/privacy/", "https://votclive.com/app/support/"]);
  assert.match(d.querySelector(".sitefoot p").textContent, /VOTC Live is a program of Greenbrier Athletic Club, Inc\., a 501\(c\)\(3\) nonprofit\./);
  const shown = sel => w.getComputedStyle(d.querySelector(sel)).display !== "none";
  assert.deepEqual([shown(".sitenav"), shown(".sitefoot")], [false, false]);   // this is the staff app
});

// votclive.com hops from the folder's address to index.html, and a browser shows an error for a page opened from a saved
// answer that came by way of a hop: on Dec 26 2026 every second visit to the fan page failed.
test("a page saved for later never carries the site's hop to index.html, and still gets refreshed", async () => {
  const BASE = "https://votclive.com/hoops/livestats/", saved = new Map(), on = {}, asked = [];
  const key = r => new URL(typeof r === "string" ? r : r.url, BASE).href.split("?")[0];
  const cache = { match: async r => saved.get(key(r)), put: async (r, x) => { saved.set(key(r), x); },
    addAll: async rs => { for (const r of rs) saved.set(key(r), await site(r)); } };
  let version = "one";
  const site = async r => {
    const url = key(r), hop = url === BASE; asked.push(url);
    if (hop && r.mode === "navigate") return { ok: false, type: "opaqueredirect", redirected: false, url, clone() { return this; } };
    const x = new Response(version, { status: 200, headers: { "content-type": "text/html" } });
    Object.defineProperty(x, "url", { value: hop ? BASE + "index.html" : url }); Object.defineProperty(x, "redirected", { value: hop });
    return x;
  };
  const self = { location: new URL(BASE + "sw.js"), addEventListener: (n, f) => { on[n] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  vm.runInNewContext(fs.readFileSync(path.join(path.dirname(FILE), "sw.js"), "utf8"),
    { self, URL, Response, Error, Promise, fetch: site, Request: class { constructor(u) { this.url = new URL(u, BASE).href; } }, caches: { open: async () => cache, keys: async () => [], delete: async () => true } });
  let wait; on.install({ waitUntil: p => { wait = p; } }); await wait;
  assert.ok(saved.has(BASE) && saved.has(BASE + "fb.js"));
  assert.deepEqual([...saved].filter(([, r]) => r.redirected).map(([k]) => k), []);
  const open = async u => { let r; on.fetch({ request: { url: u, method: "GET", mode: "navigate" }, respondWith: p => { r = p; } }); r = await r; const text = await r.clone().text(); await new Promise(f => setTimeout(f, 20)); return [r.redirected, text]; };
  version = "two";
  assert.deepEqual(await open(BASE + "?live&g=x"), [false, "one"]);   // the saved copy opens at once...
  assert.deepEqual(await open(BASE), [false, "two"]);                 // ...and the next visit has what the site had then
});
