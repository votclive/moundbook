/* Brier Stats auto-final, the cloud's half (0.40.0, Kevin 2026-12-04).
   The app makes a quiet, decided game final on the scoring iPad, or on another signed-in scorer's device once the iPad's
   heartbeat goes silent. A web page can't run while it's closed, so with every device off this job does it instead,
   every 5 minutes, with the app's rules (hoops/index.html, afPlan):
   - a game in its last period (the 4th, a jamboree's 2nd half, or an overtime) with a team ahead, never tied;
   - quiet: no play tapped, fixed or put in, no edit, and the gym board's clock not running;
   - no board: Final 15 quiet minutes on; the board ran out at 0:00 in that period with a team ahead (or the scorer ended
     the period with one): 3 minutes on. Still going / Reopen (g.af.no) put off the short way;
   - it goes last: 2 minutes after the app's own time, and only once the scoring iPad's heartbeat (hoopsBooth/<gid>.beat)
     has been silent 2 minutes, so a device that's open always gets there first.
   It writes a plain Final (no review) like the app: status, af {at, why, by:2}, the edit stamps, rev and upd. Then the fan
   page's copy, the season list row and the score bug say Final too, and VOTC Live is poked for lock screens.
   The book's period and score come from g.afs, which the app (0.40.0 on) sends with every write of a game. A game last
   written by an older version falls back to its public copy's period and score.
   Once an hour it also lists tonight's and last night's games that look stuck (still "pre" 3 hours after tip-off, or
   live but quiet 2 hours without being decided) in hoopsPublic/_stuck, for a morning heads-up. It never changes those. */
const SLOW = [10 * 60000, 15 * 60000], FAST = [90000, 180000];
const LATE = 2 * 60000, QUIET = 2 * 60000, STUCK_PRE = 3 * 3600e3, STUCK_LIVE = 2 * 3600e3;
const HOOPS = /^\d{4}-\d{2}-\d{2}-(girls|boys)(-[1-9]\d?)?$/;
const PREGAME = e => e.t === "POSS" || e.t === "NOTE" || e.t === "OUT" || (e.t === "IN" && e.lu);
const num = v => typeof v === "number" && Number.isFinite(v);
const ms = v => num(v) ? v : v && typeof v.toMillis === "function" ? v.toMillis() : 0;

// The newest thing anyone did to the game: a play tapped, fixed, taken back or put in; an edit; Still going (app: afLast).
function lastAt(g){
  let t = Math.max(num(g.upd) ? g.upd : 0, g.af && num(g.af.no) ? g.af.no : 0);
  for(const e of Array.isArray(g.ev) ? g.ev : []) if(e && typeof e === "object") for(const k of ["at", "ed", "la"]) if(num(e[k])) t = Math.max(t, e[k]);
  return t;
}
// The gym board doc as the app reads it on another device (afBoardDoc). at: when it was last written (server time).
function boardView(d, at, now){
  if(!d || d.v !== 1 || d.stale || d.bye || !num(d.cs) || !at || now - at > 3 * 3600e3) return null;
  if(d.run && now - at > 45000) return null;   // the relay writes every 30 seconds while the clock runs: it's gone
  const s = d.run ? Math.max(0, d.cs - (now - (num(d.ct) ? d.ct : now)) / 1000) : Math.max(0, d.cs);
  return {q:Number.isInteger(d.q) ? d.q : null, s:Math.floor(s * 10 + 1e-6) / 10, r:!!d.run && s > 0, us:num(d.home) ? d.home : null,
    them:num(d.vis) ? d.vis : null, end:num(d.runEnd) ? d.runEnd : null};
}
// The book: {q (period last played), us, them, Q, horn}, from the app's afs or else the public copy. Null: can't tell.
function bookOf(g, pub){
  const Q = Number.isInteger(g.quarters) && g.quarters > 0 ? g.quarters : 4, a = g.afs;
  if(a && a.v === 1 && Number.isInteger(a.q) && num(a.us) && num(a.them)) return {q:a.q, us:a.us, them:a.them, Q, horn:num(a.horn) ? a.horn : 0, from:"book"};
  if(pub && Number.isInteger(pub.q) && pub.sc && num(pub.sc.us) && num(pub.sc.them))
    return {q:pub.brk ? pub.q - 1 : pub.q, us:pub.sc.us, them:pub.sc.them, Q, horn:pub.brk ? lastAt(g) : 0, from:"public"};
  return null;
}
// When game g goes final if nothing else happens (app: afPlan): {fin, why} or null.
function planOf(g, B, b, now){
  if(!B || B.q < B.Q || B.us === B.them) return null;
  const bd = b && Number.isInteger(b.q) && b.q >= B.q ? b : null;
  if(bd && bd.us != null && bd.us === bd.them) return null;   // tied on the board: overtime
  if(bd && bd.r) return null;                                   // the clock's running: still playing
  const last = Math.max(lastAt(g), bd && bd.end ? Math.min(bd.end, now) : 0), no = g.af && num(g.af.no) ? g.af.no : 0;
  let horn = 0, why = "idle";
  if(bd && bd.s === 0 && bd.q >= B.Q && bd.us != null && bd.them != null){ horn = bd.end || last; why = "horn"; }
  else if(B.horn){ horn = B.horn; why = "end"; }
  const fast = horn > no, base = fast ? Math.max(last, horn) : last;
  return {fin:base + (fast ? FAST : SLOW)[1], why:fast ? why : "idle", last};
}
// A date and "19:30" in Greenbrier's time, as ms.
function chicagoMs(date, time){
  const [y, mo, d] = String(date).split("-").map(Number), [h, mi] = (/^\d{1,2}:\d{2}$/.test(time || "") ? time : "18:00").split(":").map(Number);
  if(![y, mo, d, h, mi].every(Number.isFinite)) return 0;
  const guess = Date.UTC(y, mo - 1, d, h, mi), p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone:"America/Chicago", hourCycle:"h23",
    year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"}).formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const seen = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return guess + (guess - seen);
}
const chicagoDay = t => new Intl.DateTimeFormat("en-CA", {timeZone:"America/Chicago", year:"numeric", month:"2-digit", day:"2-digit"}).format(new Date(t));
const parse = s => { try{ const o = JSON.parse(s); return o && typeof o === "object" ? o : null; }catch(e){ return null; } };

async function run(db, o = {}){
  const now = o.now || Date.now(), out = {finals:[], skipped:[], stuck:[], stuckChanged:false};
  const live = await db.collection("hoopsGames").where("status", "==", "live").get();
  let board;   // read once, only if a home or neutral game needs it
  const boardFor = async g => { if(g.ha === "Away") return null;
    if(board === undefined){ const d = await db.doc("hoopsPublic/_board").get(); board = d.exists ? {d:d.data(), at:ms(d.data().at) || ms(d.updateTime)} : null; }
    return board ? boardView(board.d, board.at, now) : null; };
  for(const doc of live.docs){
    const g = doc.data(), id = doc.id;
    if(g.deleted || g.practice || g.off || g.forfeit || !Array.isArray(g.ev) || !g.ev.some(e => e && !e.v && !PREGAME(e))) continue;
    let pubDoc = null; const pubOf = async () => { if(pubDoc === null){ const d = await db.doc("hoopsPublic/" + id).get(); pubDoc = d.exists ? d.data() : false; } return pubDoc || null; };
    const B = bookOf(g, g.afs ? null : parse(((await pubOf()) || {}).j));
    const p = planOf(g, B, B && B.q >= B.Q && B.us !== B.them ? await boardFor(g) : null, now);
    if(!p || now < p.fin + LATE){ if(p) out.skipped.push({id, why:"not yet", fin:p.fin}); continue; }
    const booth = await db.doc("hoopsBooth/" + id).get(), beat = booth.exists ? ms(booth.data().beat) : 0;
    if(beat && now - beat < QUIET){ out.skipped.push({id, why:"scoring iPad alive"}); continue; }
    // Final, unless something changed since this run read it (a play, an edit, another device's Final).
    const done = await db.runTransaction(async t => {
      const d = await t.get(doc.ref), x = d.exists ? d.data() : null;
      if(!x || x.status !== "live" || x.deleted || lastAt(x) !== lastAt(g)) return false;
      t.update(doc.ref, {status:"final", af:{at:now, why:p.why, by:2}, "fed.status":now, "fed.af":now, rev:(num(x.rev) ? x.rev : 0) + 1, upd:now});
      return true;
    });
    if(!done){ out.skipped.push({id, why:"changed"}); continue; }
    out.finals.push({id, us:B.us, them:B.them, why:p.why, from:B.from});
    await publish(db, id, B, now, await pubOf(), o.fetch).catch(e => out.skipped.push({id, why:"public copy: " + (e && e.message)}));
  }
  if(o.stuck !== false && (o.stuck === true || new Date(now).getUTCMinutes() < 5)) await stuck(db, now, out);
  return out;
}
// The fan page's copy, the season list's row and the score bug say Final; VOTC Live hears about it.
async function publish(db, id, B, now, pub, fetchFn){
  let poke = false;
  const j = pub && parse(pub.j);
  if(j && j.status !== "final"){ j.status = "final"; if("upd" in j) j.upd = now; await db.doc("hoopsPublic/" + id).update({j:JSON.stringify(j), upd:now}); poke = true; }
  const sRef = db.doc("hoopsPublic/_season"), s = await sRef.get(), row = s.exists && s.data().games && s.data().games[id];
  if(row && typeof row === "object" && row.status !== "final"){
    const {FieldPath} = require("firebase-admin/firestore");
    await sRef.update(new FieldPath("games", id, "status"), "final", new FieldPath("games", id, "per"), "Final",
      new FieldPath("games", id, "us"), Math.max(B.us, num(row.us) ? row.us : 0), new FieldPath("games", id, "them"), Math.max(B.them, num(row.them) ? row.them : 0),
      new FieldPath("games", id, "upd"), now, "upd", now);
    poke = true; }
  const bRef = db.doc("hoopsPublic/_bug"), b = await bRef.get(), bj = b.exists && parse(b.data().j);
  if(bj && bj.id === id && bj.status !== "final"){ bj.status = "final"; bj.upd = now; await bRef.update({j:JSON.stringify(bj), upd:now}); }
  if(poke && HOOPS.test(id) && typeof fetchFn === "function"){
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
    try{ await fetchFn("https://votc-live.expo.app/api/live/poke", {method:"POST", body:JSON.stringify({hoops:id}), signal:ac.signal}); }catch(e){}
    finally{ clearTimeout(t); }
  }
}
// Tonight's and last night's games that look stuck: never started 3 hours past tip-off, or live, quiet 2 hours and not
// decided (before the last period, or tied). Written to hoopsPublic/_stuck only when the list changes.
async function stuck(db, now, out){
  const days = [chicagoDay(now), chicagoDay(now - 864e5)], snap = await db.collection("hoopsGames").where("date", "in", days).get(), list = {};
  for(const doc of snap.docs){
    const g = doc.data(); if(g.deleted || g.practice || g.off || g.forfeit || g.scrim) continue;
    const tip = chicagoMs(g.date, g.time);
    if(g.status === "pre" && tip && now - tip > STUCK_PRE) list[doc.id] = {why:"never started", date:g.date, team:g.team || "", opp:String(g.opp || "").slice(0, 60)};
    else if(g.status === "live" && now - lastAt(g) > STUCK_LIVE){
      const B = bookOf(g, null);
      if(!B || B.q < B.Q || B.us === B.them) list[doc.id] = {why:!B ? "live, can't tell the score" : B.us === B.them ? "tied" : "stuck in period " + B.q, date:g.date, team:g.team || "",
        opp:String(g.opp || "").slice(0, 60), us:B ? B.us : null, them:B ? B.them : null}; }
  }
  out.stuck = Object.keys(list);
  // Firestore hands maps back in its own key order: compare with the keys sorted.
  const canon = v => v && typeof v === "object" ? "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}" : JSON.stringify(v);
  const ref = db.doc("hoopsPublic/_stuck"), was = await ref.get();
  if(!was.exists || canon(was.data().games || {}) !== canon(list)){ await ref.set({games:list, at:now}); out.stuckChanged = true; }
}
module.exports = {run, planOf, bookOf, boardView, lastAt, chicagoMs, chicagoDay};
