/* TG-LOGIN-WALL 2.0.0 - the whole website behind the member login, age barrier at the login (Dec 5, 2026)
   Trevor's order (Dec 5, 2026): "the whole website needs a login to get in — add the age barrier
   to the login, remove it from the barrier up in front."
   This file replaces TG-AGE-GATE 1.1.0 at the same address (/age-gate.js), so every page that
   includes the gate picks up the wall with no page edits.

   What changed from 1.1.0:
   - The front age overlay is GONE. No page asks the age question anymore.
   - A signed-out visitor on a gated page is sent to /signin with ?next=<the page they asked for>.
   - The age barrier now lives at the login: /signin asks the birth month and year FIRST
     (same bands, same tgAgeGateV1 record), then the email sign-in completes the entry.
   - The 18+ protection stands: a signed-in member whose band is under 18 still cannot open the
     casino / betting / sportsbook / poker pages (the ADULT_PAGES set from 1.1.0, unchanged);
     they get the same friendly blocked notice as before — a notice, not a question.
   - Under-13 with parent approval (band "under13-approved", set at the /signin age step after
     the family code checks out) may browse non-adult pages on this device without an account —
     member accounts stay 13+ (the E-04 sign-up guard is untouched). The pass is the localStorage
     marker tgLoginWallV1 {v:1, mode:"kid"} that /signin sets, read together with the band.

   How entry is proven (the site's own auth, nothing new collected):
   - The Supabase session the site already keeps in localStorage
     (sb-ybfqhbbpntfsvzkixrmd-auth-token) with an unexpired access token, or
   - an expired access token with a refresh token: the gate loads the site's own Supabase
     library once and asks it for the session (3 second limit), or
   - the under-13 parent-approved device pass described above.
   A band must also be on record (tgAgeGateV1) for a member to pass: a signed-in member who has
   never answered the age question on this device is sent to /signin to answer it there, and
   /signin returns them to ?next afterwards. Legacy "13plus" bands pass everywhere except the
   18+ pages, where they are sent to /signin to give the modern answer (1.1.0 asked the same
   thing with its confirm-18 screen).

   Exempt paths (never walled — see the build report for the reasoning on each):
   the login and account doors (/signin, /signup, /reset), /privacy, /menu (guest QR ordering),
   the 404 page, and the whole POW family (POW keeps its own sign-in; several POW pages still
   include this file, so the exemption is by path and cannot be missed).
   CAP (/cap, /cap-app) is NOT exempt: Trevor ruled Dec 5, 2026 — "Put CAP behind the login
   wall too." A signed-out visitor is carried to /signin and back with the full path + query
   carried in ?next=, so a texted invite link (/cap?join=<name>) survives the round trip and
   CAP's own join capture still fires on arrival; CAP's parent-approval gate (paGate) is
   untouched by this file and stays in force behind the login.

   FAIL OPEN: if anything in this check throws, if storage is blocked, or if the Supabase
   library cannot load in time, the page simply displays. A lock that breaks the site on a
   CDN hiccup is worse than no lock.
   HONEST LIMIT: this is a front-door lock on static hosting. The underlying page files stay
   fetchable by direct URL for anyone who goes around the door; only server hosting could
   change that. Nothing is collected, tracked or sent by this file beyond the site's own
   session check. */
(function () {
  "use strict";
  if (window.__tgAgeGate) return;
  window.__tgAgeGate = true;
  try { if (window.top !== window.self) return; } catch (e) { return; } /* embedded frames: the top page carries the wall */

  var VERSION = "2.0.0";
  var KEY = "tgAgeGateV1";
  var KIDKEY = "tgLoginWallV1";
  var SB_URL = "https://ybfqhbbpntfsvzkixrmd.supabase.co";
  var SB_KEY = "sb_publishable_eql-gimqJiKlIG7jFeb5ew_uw_QuQa1";
  var SB_TOKEN_KEY = "sb-ybfqhbbpntfsvzkixrmd-auth-token";
  var BANDS = { "18plus": 1, "13to17": 1, "under13-approved": 1, "13plus": 1 }; /* 13plus = 1.0.0 legacy */
  /* 18+ pages: the same set as TG-AGE-GATE 1.1.0 (casino, bets, sportsbook, poker + their tools). */
  var ADULT_PAGES = {
    "andromeda-baccarat": 1, "asteroid-keno": 1, "bets": 1, "broker": 1, "casino": 1,
    "college": 1, "comet-dice": 1, "comet-sic-bo": 1, "cosmic-slots": 1, "crater-craps": 1,
    "galaxy-wheel": 1, "lines": 1, "live": 1, "lunar-blackjack": 1, "meteor-plinko": 1,
    "nebula-roulette": 1, "odds": 1, "orbit-slots": 1, "poker": 1, "receipts": 1,
    "settlements": 1, "solar-coin-flip": 1, "space-slots": 1, "sportsbook": 1, "star-poker": 1,
    "venus-high-card": 1, "zenith-wheel": 1
  };
  /* Never walled. Keys are pageKey() values (path without leading slash or .html). */
  var EXEMPT = {
    "signin": 1, "signup": 1, "reset": 1, "privacy": 1, "menu": 1, "404": 1,
    /* POW — Point of Work keeps its own sign-in */
    "pow": 1, "pointofwork": 1, "POW/OS": 1, "pow/os": 1, "login": 1, "owner": 1,
    "manager": 1, "employee": 1, "employees": 1, "dashboard": 1, "deep": 1, "pos": 1,
    "screen": 1, "screens": 1, "workspace": 1, "badge": 1, "pager": 1, "phone": 1,
    "walkietalkie": 1, "wt": 1, "control": 1, "controls": 1, "receipt": 1,
    "receipts": 1, "layout": 1, "tables": 1, "accountant": 1, "orders": 1,
    "delivery": 1, "schedule": 1, "tickets": 1, "inventory": 1, "tasks": 1,
    "coupons": 1, "powfloat": 1, "scan": 1
    /* Note on "receipts": 1.1.0 also listed it in ADULT_PAGES (a main-site sportsbook
       receipts page existed in that audit), but the LIVE /receipts route serves the POW
       receipts page, so the POW exemption wins — the exemption is checked first. The
       ADULT_PAGES set itself is kept byte-for-byte as 1.1.0 had it. */
  };

  function pageKey() {
    var p = (location.pathname || "/").split("?")[0].replace(/\/+$/, "");
    p = p.replace(/\.html$/, "");
    return p.replace(/^\//, "");
  }
  function is18Page() { return !!ADULT_PAGES[pageKey()]; }
  function readJSON(k) { try { var r = localStorage.getItem(k); return r ? JSON.parse(r) : null; } catch (e) { return null; } }
  function band() {
    var o = readJSON(KEY);
    return o && BANDS[o.band] ? o.band : null;
  }
  function kidPass() {
    if (band() !== "under13-approved") return false;
    var m = readJSON(KIDKEY);
    return !!(m && m.mode === "kid");
  }
  /* The site's own Supabase session, straight from its localStorage record. */
  function findSession() {
    var raw = null, k, i;
    try { raw = localStorage.getItem(SB_TOKEN_KEY); } catch (e) { return { state: "error" }; }
    if (!raw) {
      try {
        for (i = 0; i < localStorage.length; i++) {
          k = localStorage.key(i);
          if (k && /^sb-.+-auth-token$/.test(k)) { raw = localStorage.getItem(k); if (raw) break; }
        }
      } catch (e) { return { state: "error" }; }
    }
    if (!raw) return { state: "none" };
    var o = null;
    try { o = JSON.parse(raw); } catch (e) { return { state: "none" }; }
    var s = o && o.currentSession ? o.currentSession : o;
    if (s && typeof s.length === "number" && s[0]) s = s[0];
    if (!s || !s.access_token) return { state: "none" };
    var exp = (typeof s.expires_at === "number" ? s.expires_at * 1000 : 0);
    if (exp && exp > Date.now() + 30000) return { state: "valid", session: s };
    if (s.refresh_token) return { state: "expired", session: s };
    return { state: "none" };
  }
  function bounce() {
    var next = location.pathname + location.search;
    try { location.replace("/signin?next=" + encodeURIComponent(next)); } catch (e) { /* fail open */ }
  }

  /* While an async session refresh is deciding, keep the page covered (same trick as 1.1.0);
     the cover ALWAYS comes off — decision, error, or the 3.5s timer, whichever is first. */
  var doc = document, html = doc.documentElement, pendingStyle = null, pendingTimer = null;
  function coverOn() {
    pendingStyle = doc.createElement("style");
    pendingStyle.id = "tgLoginWallStyle";
    pendingStyle.textContent = "html.tg-wall-pending body{visibility:hidden!important}";
    (doc.head || html).appendChild(pendingStyle);
    html.classList.add("tg-wall-pending");
    pendingTimer = setTimeout(coverOff, 3500);
  }
  function coverOff() {
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
    html.classList.remove("tg-wall-pending");
    if (pendingStyle && pendingStyle.parentNode) pendingStyle.parentNode.removeChild(pendingStyle);
    pendingStyle = null;
  }

  /* Friendly blocked notice for under-18 bands on 18+ pages (1.1.0 copy; a notice, not a question). */
  function blockedScreen() {
    coverOff();
    var st = doc.createElement("style");
    st.textContent = [
      "#tgWallBlock{position:fixed;inset:0;z-index:2147483000;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f4f1ff;background:radial-gradient(120% 90% at 50% 0%,#1d1746 0%,#0a0820 55%,#05040f 100%);display:flex;align-items:flex-start;justify-content:center;padding:24px 16px;overflow:auto}",
      "#tgWallBlock .c{width:100%;max-width:440px;margin:auto;background:rgba(20,16,48,.92);border:1px solid rgba(214,178,94,.45);border-radius:20px;padding:24px 20px;box-shadow:0 20px 60px rgba(0,0,0,.5);text-align:center}",
      "#tgWallBlock .b{font-size:20px;font-weight:700;letter-spacing:.04em;color:#e9c978;margin:0 0 12px}",
      "#tgWallBlock h1{font-size:24px;line-height:1.25;margin:0 0 10px;color:#fff}",
      "#tgWallBlock p{font-size:16px;line-height:1.5;margin:0 0 14px;color:#dcd8f0}",
      "#tgWallBlock a{display:block;min-height:48px;margin:10px 0 0;padding:12px 16px;border-radius:12px;border:1px solid #e9c978;background:#e9c978;color:#14102e;font-size:17px;font-weight:700;text-decoration:none}"
    ].join("\n");
    (doc.head || html).appendChild(st);
    html.classList.add("tg-wall-pending"); /* keep the page underneath hidden behind the notice */
    var root = doc.createElement("div");
    root.id = "tgWallBlock";
    root.innerHTML = '<div class="c" role="dialog" aria-modal="true"><p class="b">GALA♾️</p>' +
      "<h1>This page is for visitors 18 or older</h1>" +
      "<p>The casino, betting, sportsbook and poker pages are only for people who are 18 or older. " +
      "A family code can't open these pages for someone under 18.</p>" +
      '<a href="/">Go to the home page</a></div>';
    function add() { (doc.body || html).appendChild(root); }
    if (doc.body) add(); else doc.addEventListener("DOMContentLoaded", add);
  }

  /* Decide for a visitor who holds (state === "valid") or does not hold a member session. */
  function decide(state) {
    var b = band();
    if (kidPass()) {
      if (is18Page()) { blockedScreen(); return; }
      return; /* parent-approved device pass: browse on */
    }
    if (state !== "valid") { bounce(); return; }
    if (!b) { bounce(); return; } /* member still owes the age answer — /signin asks it, then returns here */
    if (b === "13plus") { if (is18Page()) bounce(); return; } /* legacy band: modern answer needed only for 18+ pages */
    if ((b === "13to17" || b === "under13-approved") && is18Page()) { blockedScreen(); return; }
    /* signed in, band on record, page allowed: proceed untouched */
  }

  function start() {
    var key = pageKey();
    if (EXEMPT[key]) return;
    var s;
    try { s = findSession(); } catch (e) { return; } /* fail open */
    if (s.state === "error") return; /* storage blocked: fail open */
    if (s.state === "valid" || s.state === "none") { decide(s.state); return; }
    /* expired access token with a refresh token: ask the site's own library, briefly. */
    coverOn();
    var done = false;
    function finish(state) { if (done) return; done = true; coverOff(); if (state) decide(state); }
    setTimeout(function () { finish(null); }, 3000); /* fail open on timeout */
    try {
      var lib = doc.createElement("script");
      lib.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
      lib.onload = function () {
        try {
          if (!window.supabase || !window.supabase.createClient) { finish(null); return; }
          var sb = window.supabase.createClient(SB_URL, SB_KEY);
          sb.auth.getSession().then(function (r) {
            finish(r && r.data && r.data.session ? "valid" : "none");
          }, function () { finish(null); });
        } catch (e) { finish(null); }
      };
      lib.onerror = function () { finish(null); }; /* CDN unreachable: fail open */
      (doc.head || html).appendChild(lib);
    } catch (e) { finish(null); }
  }

  try { start(); } catch (e) { /* fail open: the page displays */ }

  /* Compatibility for pages that read the old gate's API (1.1.0 surface). */
  window.TGAgeGate = {
    version: VERSION,
    band: band,
    is18Page: is18Page,
    openSettings: function () { try { location.href = "/signin"; } catch (e) {} } /* age settings live at the login now */
  };
})();
