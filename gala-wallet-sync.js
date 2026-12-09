/* ===== GALA WALLET SYNC v1.0 — THE WALLET FOLLOWS YOUR LOGIN =====
   One shared script for every page that carries the GALA♾️ Coin
   wallet. Galactic Go's v3.28 rung (GG328) first taught the
   wallet to save to a member's login from the game page; this
   module wakes the same sync on the whole fleet, so the wallet
   follows the login on every page that carries it.

   THE RULES, IN PLAIN WORDS (mirrored exactly from GG328):
   - DUAL SAVE, ALWAYS. The device copy (localStorage
     galaSHSV1 / galaSHSVaultV1) stays the working wallet. The
     login save rides BESIDE it, in the Supabase member_state
     row 'galacticgo_wallet_v1' — the same row GG328 writes,
     the same shape: a JSON string of { savedAt, wallet, vault }
     holding the raw wallet/vault strings (or null).
   - THE HASH decides what is "changed": FNV-1a over
     (wallet + '|' + vault), the same hash GG328 uses.
     Bookkeeping lives in the local-only key gg328Sync
     { savedAt, hash } — never uploaded. If this device's
     wallet hash differs from gg328Sync.hash, the wallet
     changed on THIS device (localDirty).
   - LOCAL DIRTY WINS. A dirty device wallet is NEVER
     overwritten by a cloud copy — it uploads instead and
     becomes the new login save.
   - CLOUD NEWER + LOCAL CLEAN → RESTORE: the cloud wallet
     lands byte-exact (a null cloud value deletes the local
     key), the bookkeeping updates, and the page refreshes
     ONCE so every reader boots from the restored wallet. The
     refresh is guarded by the sessionStorage flags
     gg327Restored / gg328Restored (shared with GG327/GG328):
     if either already stands, no second reload can happen.
   - THE DEVICE KEEPS ITS OWN BACKUP. Before any restore
     overwrites the local wallet, and again on every upload,
     the current pair is copied to galaWalletDeviceBackupV1 —
     a device-only key that is NEVER uploaded or synced.
   - SESSION KEYS ARE NEVER TOUCHED: galaSHSSessionV1 and
     galaSHSRawKeyV1 are session-scoped by design; this module
     never reads or writes them.
   - SIGNED OUT → NOTHING. No reads that write, no writes at
     all. Any network or auth failure fails silent: the page
     is never affected, and the sync simply tries again on the
     next page open (plus GG328's own rhythm while signed in:
     a 30-second tick, tab-hide, and beforeunload upload only
     when the wallet is dirty).
   - ON THE GAME PAGE THIS MODULE STANDS DOWN: if window.GG328
     exists, GG328 is canonical there and this module is inert.

   The session is detected exactly the way the site's own
   pages do it: window.supabase.createClient(project, publish-
   able key) + auth.getSession(); if the Supabase library is
   not on the page yet, the same CDN build the pages ship is
   loaded first. No new backend, no new table. */
(function(){
  'use strict';
  var api={ version:'1.0', inert:false, mode:'boot', restored:false, reloadPending:false,
            state:function(){
              var b=readBookSafe();
              return { version:'1.0', inert:api.inert, mode:api.mode,
                       bookSavedAt:b.savedAt, bookHash:b.hash,
                       currentHash:hashNowSafe(), dirty:hashNowSafe()!==b.hash,
                       restored:api.restored, reloadPending:api.reloadPending,
                       stateKey:STATE_KEY, backupKey:BACKUP_KEY };
            } };
  window.GalaWalletSync=api;

  /* The game page's own sync is canonical — stand down. */
  if(window.GG328){ api.inert=true; api.mode='inert-gg328'; return; }

  function lsGet(k){ try{ return window.localStorage.getItem(k); }catch(e){ return null; } }
  function lsSet(k,v){ try{ window.localStorage.setItem(k,v); }catch(e){} }
  function lsDel(k){ try{ window.localStorage.removeItem(k); }catch(e){} }
  function ssGet(k){ try{ return window.sessionStorage.getItem(k); }catch(e){ return null; } }
  function ssSet(k,v){ try{ window.sessionStorage.setItem(k,v); }catch(e){} }

  var SB_URL='https://ybfqhbbpntfsvzkixrmd.supabase.co';
  var SB_KEY='sb_publishable_eql-gimqJiKlIG7jFeb5ew_uw_QuQa1';
  var STATE_KEY='galacticgo_wallet_v1';
  var SYNC_KEY='gg328Sync';                  /* sync bookkeeping — never uploaded (GG328's key) */
  var BACKUP_KEY='galaWalletDeviceBackupV1'; /* device-only backup — NEVER uploaded or synced */
  var WALLET_KEY='galaSHSV1';
  var VAULT_KEY='galaSHSVaultV1';
  var GUARD_327='gg327Restored';             /* sessionStorage, shared with GG327/GG328 */
  var GUARD_328='gg328Restored';             /* sessionStorage: the coordinated reload guard */

  /* ================= THE WALLET PAIR + HASH (GG328's own) ================= */
  function walletPair(){
    return { wallet:lsGet(WALLET_KEY), vault:lsGet(VAULT_KEY) };
  }
  function hashPair(w, v){
    var s=(w===null||w===undefined?'\u0001N':String(w))+'|'+(v===null||v===undefined?'\u0001N':String(v));
    var h=0x811c9dc5;
    for(var j=0;j<s.length;j++){
      h^=s.charCodeAt(j);
      h=Math.imul(h,0x01000193)>>>0;
    }
    return ('0000000'+h.toString(16)).slice(-8);
  }
  function hashNow(){
    var p=walletPair();
    return hashPair(p.wallet, p.vault);
  }
  function hashNowSafe(){ try{ return hashNow(); }catch(e){ return ''; } }
  function readBook(){
    var b={ savedAt:0, hash:'' };
    try{
      var raw=lsGet(SYNC_KEY);
      if(raw){
        var p=JSON.parse(raw);
        if(p){
          if(typeof p.savedAt==='number') b.savedAt=p.savedAt;
          if(typeof p.hash==='string') b.hash=p.hash;
        }
      }
    }catch(e){}
    return b;
  }
  function readBookSafe(){ try{ return readBook(); }catch(e){ return { savedAt:0, hash:'' }; } }
  function writeBook(savedAt, hash){
    try{ lsSet(SYNC_KEY, JSON.stringify({ savedAt:savedAt, hash:hash })); }catch(e){}
  }
  function isDirty(){
    return hashNow()!==readBook().hash;
  }

  /* ================= THE DEVICE-ONLY BACKUP =================
     Written before a restore lands and refreshed on every
     upload — the device always keeps its own last-known-good. */
  function writeDeviceBackup(pair){
    try{
      lsSet(BACKUP_KEY, JSON.stringify({ at:Date.now(), wallet:pair.wallet, vault:pair.vault }));
    }catch(e){}
  }

  /* ================= STATE ================= */
  var sb=null, me=null, busy=false, autoArmed=false;

  /* ================= THE SAVE (device copy untouched) ================= */
  function uploadNow(){
    if(!sb || !me || busy) return false;
    var pair=walletPair();
    var h=hashPair(pair.wallet, pair.vault);
    busy=true;
    var savedAt=Date.now();
    var payload=JSON.stringify({ savedAt:savedAt, wallet:pair.wallet, vault:pair.vault });
    try{
      sb.from('member_state').upsert([{ user_id:me.id, state_key:STATE_KEY, state_value:payload }], { onConflict:'user_id,state_key' }).then(function(r){
        busy=false;
        if(r && r.error) return;             /* fail silent — try again next page open */
        writeBook(savedAt, h);
        writeDeviceBackup(pair);             /* the device keeps its own last-known-good copy */
      }, function(){ busy=false; });         /* fail silent */
    }catch(e){
      busy=false;
      return false;
    }
    return true;
  }
  function tick(){
    if(api.mode!=='in') return false;
    if(!isDirty()) return false;
    return uploadNow();
  }
  function armAutoSave(){
    if(autoArmed) return;
    autoArmed=true;
    try{ window.setInterval(tick, 30000); }catch(e){}
    try{
      document.addEventListener('visibilitychange', function(){
        var hidden=false;
        try{ hidden=!!document.hidden || document.visibilityState==='hidden'; }catch(e){}
        if(hidden) tick();
      });
    }catch(e){}
    try{ window.addEventListener('beforeunload', function(){ tick(); }); }catch(e){}
  }

  /* ================= THE RESTORE (backup first, always) ================= */
  function scheduleReload(){
    api.reloadPending=true;
    window.setTimeout(function(){
      try{ window.location.reload(); }catch(e){}
    }, 600);
  }
  function applyCloudWallet(cloud){
    var before=walletPair();
    if(before.wallet!==null && before.wallet!==undefined){
      writeDeviceBackup(before);   /* this device keeps its own copy before the login save lands */
    }
    var cw=(cloud.wallet===null||cloud.wallet===undefined)?null:String(cloud.wallet);
    var cv=(cloud.vault===null||cloud.vault===undefined)?null:String(cloud.vault);
    if(cw===null) lsDel(WALLET_KEY); else lsSet(WALLET_KEY, cw);
    if(cv===null) lsDel(VAULT_KEY); else lsSet(VAULT_KEY, cv);
    writeBook(cloud.savedAt, hashPair(cw, cv));
    api.restored=true;
    if(ssGet(GUARD_327)==='1' || ssGet(GUARD_328)==='1'){
      /* A restore already refreshed this session — never loop. */
    } else {
      ssSet(GUARD_327,'1');
      ssSet(GUARD_328,'1');
      scheduleReload();
    }
  }
  function reconcile(cloud){
    var book=readBook();
    var pair=walletPair();
    var dirty=hashPair(pair.wallet, pair.vault)!==book.hash;
    if(!cloud){
      if(pair.wallet!==null || pair.vault!==null) uploadNow();
      return;
    }
    var cloudMoved=typeof cloud.savedAt==='number' && cloud.savedAt>(book.savedAt||0);
    if(!cloudMoved){
      if(dirty) uploadNow();
      return;
    }
    if(dirty){
      /* CONFLICT — this device's wallet wins. It is not
         overwritten; it becomes the new cloud save. */
      uploadNow();
      return;
    }
    applyCloudWallet(cloud);
  }

  /* ================= SIGN-IN (the site's own pattern) ================= */
  function enterSignedIn(){
    api.mode='in';
    try{
      sb.from('member_state').select('state_key,state_value').eq('user_id', me.id).eq('state_key', STATE_KEY).then(function(rr){
        var cloud=null;
        try{
          if(rr && rr.data && rr.data[0] && rr.data[0].state_value){
            var parsed=JSON.parse(rr.data[0].state_value);
            if(parsed && typeof parsed.savedAt==='number' && ('wallet' in parsed || 'vault' in parsed)) cloud=parsed;
          }
        }catch(e){}
        reconcile(cloud);
        armAutoSave();
      }, function(){ armAutoSave(); });      /* fail silent */
    }catch(e){ armAutoSave(); }
  }
  function bootWithClient(){
    if(!window.supabase || !window.supabase.createClient){ api.mode='guest'; return; }
    try{ sb=window.supabase.createClient(SB_URL, SB_KEY); }catch(e){ api.mode='guest'; return; }
    try{
      sb.auth.getSession().then(function(r){
        var sess=r && r.data ? r.data.session : null;
        if(!sess || !sess.user){ api.mode='guest'; return; }   /* signed out → nothing at all */
        me=sess.user;
        enterSignedIn();
      }, function(){ api.mode='guest'; });
    }catch(e){ api.mode='guest'; }
  }
  (function boot(){
    try{
      if(window.supabase && window.supabase.createClient){ bootWithClient(); return; }
      var s=document.createElement('script');
      s.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
      s.onload=function(){ try{ bootWithClient(); }catch(e){} };
      s.onerror=function(){ api.mode='guest'; };
      document.head.appendChild(s);
    }catch(e){ api.mode='guest'; }
  })();
})();
