// ==UserScript==
// @name         ChatGPT — статус ответа во вкладке
// @namespace    local.chatgpt.tab-status
// @version      1.2.5
// @description  Статусы ответа, настраиваемый звук и мигающие оповещения во вкладках ChatGPT.
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_getTab
// @grant        GM_saveTab
// @grant        GM_getTabs
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_listValues
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @updateURL    https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_tab_status.user.js
// @downloadURL  https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_tab_status.user.js
// ==/UserScript==
(() => {
  'use strict';
  const root = document.documentElement;
  if (root.dataset.cgTabStatusInstalled) return;
  root.dataset.cgTabStatusInstalled = '1';
  const STOP_EXACT = 'button[data-testid="stop-button"],button[aria-label="Stop generating" i],button[aria-label="Stop streaming" i],button[aria-label="Остановить генерацию" i],button[aria-label="Остановить ответ" i],button[aria-label="Прекратить генерацию" i]';
  const CONTROL = 'button,[role="button"]';
  const COMPOSER = 'form, [data-type="unified-composer"], [data-testid="composer"], #composer-background, #composer';
  const STREAM = '.result-streaming, [data-is-streaming="true"], [data-streaming="true"]';
  const USER = '[data-message-author-role="user"], section[data-turn="user"]';
  const ASSISTANT = '[data-message-author-role="assistant"], section[data-turn="assistant"]';
  const SEND = '[data-testid="send-button"], button[aria-label="Send prompt" i], button[aria-label="Send message" i], button[aria-label="Отправить сообщение" i], button[aria-label="Отправить запрос" i], button[aria-label="Отправить" i]';
  const STOP_LABEL = /^(?:stop(?: (?:generating|streaming|response|generation|answer|the response|the generation))?|cancel generation|(?:остановить|прекратить|прервать)(?: (?:генерацию|ответ|выполнение|формирование ответа|создание ответа|генерацию ответа|потоковую передачу|выполнение запроса))?)[.!…]?$/iu;
  const COMPLETE = '[data-testid="copy-turn-action-button"], [data-testid="good-response-turn-action-button"], [data-testid="bad-response-turn-action-button"], [data-testid="regenerate-turn-action-button"]';
  const ICON = 'link[rel~="icon" i]';
  const ICON_COLORS = Object.freeze({running:'#B28719', done:'#2563EB', viewed:'#74777D', stopped:'#6B7280', awaiting:'#DC2626', action:'#A21CAF'});
  const STATUS_LABELS=Object.freeze({running:'В работе',done:'Прочитать',viewed:'Прочитано',stopped:'Остановлено',awaiting:'Ждёт действия',action:'Надо подумать'});
  const prefix = /^(?:В работе|Прочитать|Прочитано|Остановлено|Ждёт действия|Надо подумать)(?: · другой чат)?(?: \([0-9]+\))? \| /u;
  const WAIT_PHRASE = 'ТРЕБУЕТСЯ ДЕЙСТВИЕ ПОЛЬЗОВАТЕЛЯ.';
  function waitingMarker(el) {
    if (!el) return false;
    const normalize = s => (s || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    const lines = normalize(el.innerText || el.textContent).split(/\r?\n/).map(normalize).filter(Boolean);
    if (lines.at(-1) !== WAIT_PHRASE) return false;
    const walk = el.ownerDocument.createTreeWalker(el, 4);
    let node, last = null;
    while ((node = walk.nextNode())) {
      if (normalize(node.nodeValue) && !node.parentElement?.closest('[hidden],[aria-hidden="true"]')) last = node;
    }
    return !!last && !last.parentElement?.closest('pre,code,blockquote,li');
  }
  const quietMs = 1800;
  let waitCandidate = null, waitSince = null;
  let state = 'idle', route = location.pathname, absentSince = null, cancelled = false;
  let pending = null, audio = null, previousStop = null, ignoredStop = null;
  let lastUser = null, lastAssistant = null, startingAssistant = null, sendAt = 0, source = '', seenBusy = false, fallbackRunning = false, userAt = 0;
  let diagnosticUntil = 0, diagnosticState = 'running', iconBlocked = false, lastError = '', scanCount = 0;
  const VERSION = '1.2.5';
  const icons = new Map(), iconCache = new Map();
  let ownedIcon = null;
  let runSerial=0, runToken='', initialAnswerKey=null, initialAnswerText='';
  const BRIDGE='data-cg-tab-status-signal';
  const cleanText=el=>(el?.innerText||el?.textContent||'').trim();
  function publish(kind,user=null,assistant=null) {
    if(kind==='done') {
      if(user?.el) user.el.setAttribute('data-cg-tab-user-run',runToken);
      if(assistant?.el) assistant.el.setAttribute('data-cg-tab-answer-run',runToken);
    }
    const changed=kind==='done' && !!assistant && (assistant.key!==initialAnswerKey || cleanText(assistant.el)!==initialAnswerText);
    root.setAttribute(BRIDGE,JSON.stringify({version:1,run:runToken,kind,route:location.pathname,changed:!!changed,awaitingUser:kind==='done'&&state==='awaiting'}));
    document.dispatchEvent(new Event('cg-tab-status-signal'));
  }
  // Notification preferences are script-wide; operational state and bridge remain per chat.
  const SETTINGS_KEY = 'notification-settings-v1';
  const MELODIES = Object.freeze({
    classic: {name:'Классика · 0,43 с', notes:[[660,0,.20],[880,.20,.23]]},
    ping: {name:'Пинг · 0,18 с', notes:[[987.77,0,.18]]},
    crystal: {name:'Кристалл · 0,38 с', notes:[[783.99,0,.14],[1174.66,.16,.22]]},
    message: {name:'Сообщение · 0,65 с', notes:[[523.25,0,.13],[659.25,.16,.13],[1046.50,.32,.33]]},
    cascade: {name:'Каскад · 1,12 с', notes:[[523.25,0,.15],[659.25,.18,.15],[783.99,.36,.15],[1046.50,.55,.57]]},
    attention: {name:'Внимание · 0,78 с', notes:[[659.25,0,.19],[493.88,.28,.19],[659.25,.56,.22]]},
    bell: {name:'Колокольчики · 1,35 с', notes:[[880,0,.20],[659.25,.25,.20],[880,.50,.20],[1046.50,.80,.55]]}
  });
  function gmRead(key, fallback) { try { return GM_getValue(key, fallback); } catch(e) { lastError=String(e); return fallback; } }
  function gmWrite(key, value) { try { GM_setValue(key, value); return true; } catch(e) { lastError=String(e); return false; } }
  function normalizeSettings(x={}) {
    x=x&&typeof x==='object'?x:{};
    const v=Number(x.volume??80);
    return {sound:typeof x.sound==='boolean'?x.sound:gmRead('sound',true)!==false,
      volume:Number.isFinite(v)?Math.max(0,Math.min(100,Math.round(v))):80,
      done: Object.hasOwn(MELODIES,x.done)?x.done:'crystal',
      awaiting:Object.hasOwn(MELODIES,x.awaiting)?x.awaiting:'attention',
      blink:x.blink!==false, allTabs:x.allTabs===true, activeSound:x.activeSound===true, intensity:['quiet','brief','persistent'].includes(x.intensity)?x.intensity:(x.blink===false?'quiet':'brief'), titleMode:['name','both','status','active'].includes(x.titleMode)?x.titleMode:'name'};
  }
  let prefs=normalizeSettings(gmRead(SETTINGS_KEY,{}));
  const foreground = () => !document.hidden && document.hasFocus();
  const playing=new Set();
  function stopChime() {
    for(const item of playing) { try { item.osc.stop(); item.osc.disconnect(); item.gain.disconnect(); } catch(_) {} }
    playing.clear();
  }
  function unlockAudio(force=false) {
    if (!force && !prefs.sound) return Promise.resolve();
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return Promise.resolve();
      audio ||= new AC();
      if (audio.state === 'suspended') return audio.resume().catch(() => {});
    } catch (_) { /* visual state remains independent */ }
    return Promise.resolve();
  }
  function chime(kind='done',preview=false) {
    if ((!prefs.sound&&!preview)||prefs.volume===0||!audio||audio.state!=='running') return false;
    stopChime();
    try {
      const t=audio.currentTime+.015, peak=.50*prefs.volume/100;
      for (const [frequency,offset,duration] of MELODIES[prefs[kind]||prefs.done].notes) {
        const osc=audio.createOscillator(), gain=audio.createGain(), start=t+offset;
        osc.type='sine'; osc.frequency.value=frequency;
        gain.gain.setValueAtTime(.0001,start);
        gain.gain.exponentialRampToValueAtTime(Math.max(.0001,peak),start+.018);
        gain.gain.exponentialRampToValueAtTime(.0001,start+duration-.008);
        osc.connect(gain); gain.connect(audio.destination);
        const item={osc,gain}; playing.add(item);
        osc.onended=()=>{playing.delete(item); try{osc.disconnect();gain.disconnect();}catch(_){} };
        osc.start(start); osc.stop(start+duration);
      }
      return true;
    } catch (_) { stopChime(); return false; }
  }
  // Each document owns one notice key. No remote notice can change the local favicon,
  // generation state, bridge, or trigger sound. Separate keys avoid lost concurrent events.
  const NOTICE_PREFIX='cg-tab-notice-v1:';
  const TAB_ID=globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const NOTICE_KEY=NOTICE_PREFIX+TAB_ID, LEASE_MS=5*60*1000, HEARTBEAT_MS=45000;
  let ownNotice=null, lastNoticeAt=0, remoteNotices=[], leaving=false;
  let baseTitle=document.title, appliedTitle=null, blinkSignature='', blinkStart=0;
  function clearOwnNotice() {
    if(!ownNotice) return;
    try { if(typeof GM_deleteValue==='function') GM_deleteValue(NOTICE_KEY); else gmWrite(NOTICE_KEY,null); }
    catch(e) { lastError=String(e); }
    ownNotice=null; lastNoticeAt=0;
  }
  function syncNotice() {
    const kind=state==='done'||state==='awaiting'?state:null;
    if(leaving||!kind||!prefs.allTabs||!prefs.blink||prefs.intensity==='quiet') {clearOwnNotice();return;}
    const now=Date.now();
    const token=kind+':'+route+':'+runToken;
    if(ownNotice?.token===token&&now-lastNoticeAt<HEARTBEAT_MS) return;
    const rec={token,kind,expires:now+LEASE_MS};
    if(gmWrite(NOTICE_KEY,rec)) {ownNotice=rec;lastNoticeAt=now;}
  }
  function collectNotices() {
    remoteNotices=[];
    if(!prefs.allTabs||!prefs.blink||prefs.intensity==='quiet'||typeof GM_listValues!=='function') return;
    try {
      const now=Date.now();
      for(const key of GM_listValues()) {
        if(!key.startsWith(NOTICE_PREFIX)||key===NOTICE_KEY) continue;
        const n=gmRead(key,null);
        if(!n||!Number.isFinite(n.expires)||n.expires<=now) continue;
        if(n.kind==='done'||n.kind==='awaiting') remoteNotices.push(n.kind);
      }
    } catch(e) { lastError=String(e); }
  }
  // Manual metadata is stored separately from transient notices and the native chat title.
  const ALIAS_PREFIX='cg-tab-alias-v1:', ACTION_PREFIX='cg-tab-action-v1:';
  let aliasChat=null, aliasValue='', aliasLoaded=false;
  function currentChat() { return chatId(location.pathname); }
  function readAlias(force=false) {
    const id=currentChat();
    if(force||!aliasLoaded||id!==aliasChat) {
      aliasChat=id; aliasLoaded=true;
      const value=id?gmRead(ALIAS_PREFIX+id,''):'';
      aliasValue=typeof value==='string'?value:'';
    }
    return aliasValue;
  }
  function saveAlias(value) {
    const id=currentChat();
    if(!id) return false;
    const cleaned=value.replace(/\s+/g,' ').trim().slice(0,200);
    if(!gmWrite(ALIAS_PREFIX+id,cleaned)) return false;
    readAlias(true); renderTitle(); return true;
  }
  function renameTab() {
    if(!currentChat()) { alert('Сначала открой сохранённый чат.'); return; }
    const value=prompt('Название вкладки (пустое поле — восстановить исходное название):',readAlias()||baseTitle);
    if(value!==null&&!saveAlias(value)) alert('Не удалось сохранить название вкладки.');
  }
  function savedAction(path=location.pathname) {
    const id=chatId(path); return !!id&&gmRead(ACTION_PREFIX+id,false)===true;
  }
  function storeAction(value,path=location.pathname) {
    const id=chatId(path); return !!id&&gmWrite(ACTION_PREFIX+id,value);
  }
  function clearSavedAction(path=location.pathname) {
    if(savedAction(path)) storeAction(false,path);
  }
  // Manual action is also available for an already completed, loaded chat.
  // A manual visual mark may override awaiting, but never a live generation.
  function canMarkAction() {
    if(!currentChat()||state==='running'||stopButton()) return false;
    const pair=currentPair();
    if(streaming(pair.assistant)||pair.inProgress)return false;
    return state==='action'||state==='awaiting'||state==='viewed'||state==='done'||(state==='idle'&&!!pair.assistant&&pair.matching&&pair.ready);
  }
  const CONTROL_POSITION_KEY='tab-status-control-position-v1';
  const savedPosition=gmRead(CONTROL_POSITION_KEY,null);
  let controlPosition=savedPosition&&Number.isFinite(savedPosition.x)&&Number.isFinite(savedPosition.y)?savedPosition:null;
  let actionControl=null, controlDrag=null, suppressClickUntil=0;
  function positionActionControl() {
    if(!actionControl?.isConnected)return;
    const vw=window.innerWidth,vh=window.innerHeight;
    const clamp=(n,max)=>Math.max(8,Math.min(Math.max(8,max-8),n));
    const w=actionControl.offsetWidth||78,h=actionControl.offsetHeight||36;
    let x,y;
    if(controlPosition){x=controlPosition.x;y=controlPosition.y;}
    else {
      const area=el=>visible(el)&&!el.closest('aside,nav,[data-testid="sidebar"]')&&el.getBoundingClientRect().width>180;
      const header=['#page-header','[data-testid="conversation-header"]','main header','header[role="banner"]','header'].map(sel=>[...document.querySelectorAll(sel)].find(el=>area(el)&&el.getBoundingClientRect().top<100&&el.getBoundingClientRect().bottom>0)).find(Boolean);
      const main=[...document.querySelectorAll('main,[role="main"]')].find(area);
      const hr=header?.getBoundingClientRect(), mr=main?.getBoundingClientRect();
      const side=[...document.querySelectorAll('aside,[data-testid="sidebar"],#stage-slideover-sidebar')].filter(visible).map(el=>el.getBoundingClientRect()).filter(r=>r.left<40&&r.right>40&&r.right<vw*.65);
      x=Math.max(hr?.left||0,mr?.left||0,...side.map(r=>r.right),0)+16;
      y=Math.max(48,(hr?.bottom||46)+8);
      // The existing auto-next panel also defaults to the top left. Avoid it without moving it.
      const auto=document.getElementById('cg-auto-next-panel');
      if(auto&&visible(auto)){
        const r=auto.getBoundingClientRect();
        if(x<r.right+6&&x+w>r.left-6&&y<r.bottom+6&&y+h>r.top-6){
          if(r.bottom+8+h<=vh-8)y=r.bottom+8;
          else if(r.right+8+w<=vw-8)x=r.right+8;
        }
      }
    }
    for(const [key,value] of [['left',clamp(x,vw-w)+'px'],['top',clamp(y,vh-h)+'px']]){
      if(actionControl.style[key]!==value)actionControl.style[key]=value;
    }
  }
  function resetControlPosition(){controlPosition=null;gmWrite(CONTROL_POSITION_KEY,null);positionActionControl();}
  function bindControlDrag(sh){
    for(const button of sh.querySelectorAll('.grip')){
      button.addEventListener('pointerdown',e=>{
        if(e.button!==0||!e.isPrimary||controlDrag)return;
        suppressClickUntil=0;
        const r=actionControl.getBoundingClientRect();
        try{button.setPointerCapture(e.pointerId);}catch(_){return;}
        controlDrag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,moved:false};
      });
      button.addEventListener('pointermove',e=>{
        if(!controlDrag||e.pointerId!==controlDrag.id)return;
        const dx=e.clientX-controlDrag.x,dy=e.clientY-controlDrag.y;
        if(!controlDrag.moved&&Math.hypot(dx,dy)<5)return;
        controlDrag.moved=true;
        controlPosition={x:controlDrag.left+dx,y:controlDrag.top+dy};
        positionActionControl();
        e.preventDefault();
      });
      const end=e=>{
        if(!controlDrag||e.pointerId!==controlDrag.id)return;
        if(controlDrag.moved){
          const r=actionControl.getBoundingClientRect();
          controlPosition={x:r.left,y:r.top};
          gmWrite(CONTROL_POSITION_KEY,controlPosition);
          suppressClickUntil=Date.now()+500;
        }
        controlDrag=null;
      };
      button.addEventListener('pointerup',end);
      button.addEventListener('pointercancel',end);
      button.addEventListener('lostpointercapture',end);
      button.addEventListener('click',e=>{
        if(e.detail!==0&&Date.now()<suppressClickUntil){e.preventDefault();e.stopImmediatePropagation();}
      },true);
    }
  }
  window.addEventListener('resize',()=>{syncTaskExpansion();positionActionControl();});
  // Shared per-chat tasks, independent of response/read state. Native tab inventory
  // is per userscript install; no browser-wide URL enumeration or remote API.
  const TODO_PREFIX='cg-tab-todo-v1:', META_PREFIX='cg-tab-workspace-meta-v1:', OPEN_KEY='cg-tab-workspace-expanded-v1';
  const TASK_SIZE_KEY='cg-tab-workspace-size-v1';
  const storedTaskSize=gmRead(TASK_SIZE_KEY,null);
  let taskSize=storedTaskSize&&Number.isFinite(storedTaskSize.width)&&Number.isFinite(storedTaskSize.height)&&storedTaskSize.width>0&&storedTaskSize.height>0?storedTaskSize:null;
  let taskBox=null, taskContent=null, taskToggle=null, taskExpanded=gmRead(OPEN_KEY,null), tabInventory=null, tabObject=null, tabLoading=false, todoSignature='', lastTabSnapshot='';
  const workspaceSnapshot=()=>{const id=currentChat();return id?{id,title:readAlias()||baseTitle||'Чат',url:location.origin+location.pathname,state,at:Date.now()}:null;};
  function updateWorkspaceInventory(){
    const current=workspaceSnapshot();
    if(current){const k=META_PREFIX+current.id, old=gmRead(k,null);if(!old||old.title!==current.title||old.url!==current.url||old.state!==current.state)gmWrite(k,current);}
    if(typeof GM_getTab==='function'&&typeof GM_saveTab==='function'){
      const save=()=>{const snapshot=JSON.stringify(current&&{...current,at:0});if(snapshot!==lastTabSnapshot){lastTabSnapshot=snapshot;tabObject.cgWorkspace=current;try{GM_saveTab(tabObject);}catch(_){lastTabSnapshot='';}}};
      if(tabObject)save();else if(!tabLoading){tabLoading=true;try{GM_getTab(obj=>{tabLoading=false;tabObject=obj||{};save();});}catch(_){tabLoading=false;}}
    }
    if((taskBox&&!taskBox.hidden||gmRead(INBOX_ENABLED,true)!==false)&&typeof GM_getTabs==='function'){try{GM_getTabs(tabs=>{tabInventory=Object.values(tabs||{}).map(t=>t?.cgWorkspace).filter(t=>t&&typeof t.id==='string'&&typeof t.title==='string');for(const t of tabInventory){const k=META_PREFIX+t.id;if(!gmRead(k,null)&&t.url)gmWrite(k,t);}renderTasks();});}catch(_){tabInventory=null;}}
    renderTasks();
    renderInbox();
  }

  // Local visual inbox; no changes to native chat titles, archive or server state.
  const BRAIN_PATH='M12 5a3 3 0 0 0-5.7-1.3A4 4 0 0 0 3.8 10a4 4 0 0 0 .4 7.3A4 4 0 0 0 12 18V5m0 0a3 3 0 0 1 5.7-1.3A4 4 0 0 1 20.2 10a4 4 0 0 1-.4 7.3A4 4 0 0 1 12 18M6.3 3.7A4 4 0 0 0 7 8m10.7-4.3A4 4 0 0 1 17 8M3.8 10A4 4 0 0 1 8 12m12.2-2A4 4 0 0 0 16 12M4.2 17.3A4 4 0 0 1 8 16m11.8 1.3A4 4 0 0 0 16 16M12 9c0 2-1 3-3 4m3-4c0 2 1 3 3 4';
  const BRAIN_SVG='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+BRAIN_PATH+'"/></svg>';
  const INBOX_PREFIX='cg-tab-inbox-processed-v1:', INBOX_ENABLED='cg-tab-inbox-enabled-v1';
  const INBOX_ROOTS='#stage-sidebar,#stage-slideover-sidebar,[data-testid="sidebar"],nav[aria-label="Chat history" i],nav[aria-label="История чатов" i]';
  let inboxMode='inbox', inboxError='';
  const inboxRows=new Map(), inboxBars=new Map(), inboxWrappers=new Set();
  const validInboxId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(id);
  function inboxId(link){try{const u=new URL(link.getAttribute('href'),location.origin);const id=u.origin===location.origin?u.pathname.match(/\/c\/([A-Za-z0-9_-]{1,160})\/?$/)?.[1]:null;return validInboxId(id)?id:null;}catch(_){return null;}}
  function inboxRecord(id){if(!validInboxId(id))return null;const v=gmRead(INBOX_PREFIX+id,null);return v?.done===true?v:null;}
  function setInboxDone(id,done){
    if(!validInboxId(id))return false;
    const ok=gmWrite(INBOX_PREFIX+id,{done:!!done,at:Date.now()});inboxError=ok?'':'Не удалось сохранить отметку. Повтори действие.';renderInbox();return ok;
  }
  function returnInbox(id){if(inboxRecord(id))return setInboxDone(id,false);return false;}
  function inboxAttr(el,key,value){if(el.getAttribute(key)!==value)el.setAttribute(key,value);}
  function inboxText(el,value){if(el.textContent!==value)el.textContent=value;}
  function removeInboxRow(link,entry){
    link.removeAttribute('data-cg-inbox-row');link.removeAttribute('data-cg-inbox-hidden');link.removeAttribute('data-cg-inbox-processed');
    entry.check.remove();entry.badge?.remove();inboxRows.delete(link);
  }
  function clearInbox(){
    for(const [link,entry] of inboxRows)removeInboxRow(link,entry);
    for(const bar of inboxBars.values())bar.el.remove();inboxBars.clear();
    for(const wrapper of inboxWrappers)wrapper.removeAttribute('data-cg-inbox-wrapper-hidden');inboxWrappers.clear();
    document.getElementById('cg-tab-inbox-style')?.remove();
  }
  function inboxStyle(){
    if(document.getElementById('cg-tab-inbox-style'))return;
    const style=document.createElement('style');style.id='cg-tab-inbox-style';
    style.textContent='[data-cg-inbox-toolbar]{display:flex;flex-wrap:wrap;align-items:center;gap:3px;padding:4px 8px;flex:none;color:var(--text-primary,CanvasText);font:12px/1.35 system-ui,sans-serif}[data-cg-inbox-toolbar] button{border:0;border-radius:6px;padding:5px 6px;background:transparent;color:inherit;cursor:pointer;font:inherit;white-space:nowrap}[data-cg-inbox-toolbar] button:hover,[data-cg-inbox-toolbar] button[aria-pressed=true],[data-cg-inbox-check]:hover{background:color-mix(in srgb,currentColor 10%,transparent)}[data-cg-inbox-toolbar] button:focus-visible,[data-cg-inbox-check]:focus-visible{outline:2px solid currentColor;outline-offset:1px}[data-cg-inbox-summary]{width:100%;font-size:11px;color:var(--text-secondary,GrayText);padding:0 6px}[data-cg-inbox-check]{position:absolute;z-index:2;margin:4px 0 0 4px;width:24px;height:24px;border:0;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;background:transparent;color:var(--text-secondary,GrayText);cursor:pointer;padding:3px}[data-cg-inbox-check] svg,[data-cg-inbox-status] svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}[data-cg-inbox-check][aria-checked=false] path{display:none}a[data-cg-inbox-row]{padding-inline-start:32px!important}a[data-cg-inbox-processed=true]{text-decoration:line-through;color:var(--text-secondary,GrayText)}[data-cg-inbox-hidden=true],[data-cg-inbox-wrapper-hidden=true]{display:none!important}[data-cg-inbox-status]{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--text-secondary,GrayText);width:16px;height:16px;margin-inline-start:4px;pointer-events:none}';
    (document.head||root).append(style);
  }
  const INBOX_STATUS_PATHS={running:'M12 6v6l4 2 M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',awaiting:'M12 7v6m0 4h.01 M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',action:BRAIN_PATH,done:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M7 12l3 3 7-7',viewed:'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6m10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6',stopped:'M9 5v14m6-14v14'};
  function inboxStatus(id){
    if(id===currentChat())return state;
    if(savedAction('/c/'+id))return 'action';
    const live=tabInventory?.find(t=>t.id===id);
    if(live)return live.state;
    const s=gmRead(META_PREFIX+id,null)?.state;
    return s==='running'||s==='action'?'idle':s;
  }
  function inboxBar(side){
    let bar=inboxBars.get(side);
    if(bar?.el.isConnected&&bar.el.parentElement===side)return bar;
    bar?.el.remove();
    const el=document.createElement('div');el.setAttribute('data-cg-inbox-toolbar','');el.setAttribute('role','group');el.setAttribute('aria-label','Инбокс чатов');
    const buttons={};
    for(const [mode,label] of [['inbox','Входящие'],['processed','Обработанные'],['all','Все']]){
      const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();inboxMode=mode;renderInbox();});el.append(b);buttons[mode]=b;
    }
    const summary=document.createElement('span');summary.setAttribute('data-cg-inbox-summary','');summary.setAttribute('role','status');el.append(summary);side.prepend(el);
    bar={el,buttons,summary};inboxBars.set(side,bar);return bar;
  }
  // A row wrapper may also contain its native contextual menu. Do not hide a
  // container that includes another chat, a section heading or unrelated controls.
  function inboxMenuControl(el){
    if(!el.matches('button,[role="button"]'))return false;
    if(el.getAttribute('aria-haspopup')==='menu')return true;
    const labels=[el.getAttribute('aria-label'),el.getAttribute('title'),el.getAttribute('data-testid')].filter(Boolean);
    return labels.some(label=>/^(?:(?:open|show)[\s_-]+)?(?:(?:chat|conversation)[\s_-]+)?(?:menu|options|more(?:[\s_-]+actions)?|actions)(?:$|[\s_-])|^(?:меню|открыть\s+меню|дополнительн[а-яё]*\s+действи|другие\s+действия)/iu.test(label.trim()));
  }
  function inboxMenuSibling(el){
    if(inboxMenuControl(el))return true;
    if(!el.matches('div,span'))return false;
    const controls=[...el.querySelectorAll('button,[role="button"],a,input,select,textarea,[role="link"]')];
    return controls.length===1&&inboxMenuControl(controls[0])&&/^(?:…|⋯|\.\.\.)?$/.test(el.textContent.trim());
  }
  function inboxRowWrapper(link,entry,side){
    const parent=link.parentElement;
    if(!parent||parent===side||!parent.matches('div,li,[role="listitem"]'))return null;
    if([...parent.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))return null;
    const children=[...parent.children];
    if(!children.includes(link)||!children.includes(entry.check))return null;
    return children.every(child=>child===link||child===entry.check||inboxMenuSibling(child))?parent:null;
  }
  function renderInbox(){try{if(inboxError.startsWith('Инбокс: '))inboxError='';renderInboxImpl();}catch(e){inboxError='Инбокс: '+String(e?.message||e);try{clearInbox();}catch(_){} }}
  function renderInboxImpl(){
    if(gmRead(INBOX_ENABLED,true)===false){clearInbox();return;}
    const sides=[...document.querySelectorAll(INBOX_ROOTS)].filter(side=>[...side.querySelectorAll('a[href]')].some(inboxId));
    const roots=sides.filter(side=>!sides.some(other=>other!==side&&side.contains(other)));
    const found=new Set(), wrappers=new Set(), records=new Map(), statuses=new Map();
    for(const [side,bar] of inboxBars)if(!roots.includes(side)){bar.el.remove();inboxBars.delete(side);}
    if(roots.length)inboxStyle();
    for(const side of roots){
      const links=[...side.querySelectorAll('a[href]')].map(link=>({link,id:inboxId(link)})).filter(x=>x.id);
      const ids=new Set(links.map(x=>x.id));let doneCount=0;
      for(const id of ids){if(!records.has(id))records.set(id,!!inboxRecord(id));if(records.get(id))doneCount++;}
      const bar=inboxBar(side);
      for(const [mode,b] of Object.entries(bar.buttons)){
        const n=mode==='inbox'?ids.size-doneCount:mode==='processed'?doneCount:ids.size;
        inboxText(b,(mode==='inbox'?'Входящие':mode==='processed'?'Обработанные':'Все')+' '+n);inboxAttr(b,'aria-pressed',String(mode===inboxMode));
      }
      inboxText(bar.summary,inboxError||(inboxMode==='inbox'&&ids.size===doneCount?'Среди загруженных чатов входящих нет.':'Счётчики по загруженным чатам.'));
      for(const {link,id} of links){
        found.add(link);let entry=inboxRows.get(link);
        if(!entry){
          const check=document.createElement('button');check.type='button';check.setAttribute('data-cg-inbox-check','');check.setAttribute('role','checkbox');
          check.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="m7 12 3 3 7-7"/></svg>';
          check.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();const cid=check.getAttribute('data-cg-inbox-id');if(validInboxId(cid))setInboxDone(cid,!inboxRecord(cid));});
          entry={check,badge:null};inboxRows.set(link,entry);
        }
        if(entry.check.nextElementSibling!==link)link.before(entry.check);
        const done=records.get(id),hide=inboxMode==='inbox'?done:inboxMode==='processed'?!done:false;
        inboxAttr(link,'data-cg-inbox-row','');inboxAttr(link,'data-cg-inbox-processed',String(done));inboxAttr(link,'data-cg-inbox-hidden',String(hide));
        inboxAttr(entry.check,'data-cg-inbox-id',id);inboxAttr(entry.check,'data-cg-inbox-hidden',String(hide));inboxAttr(entry.check,'aria-checked',String(done));
        const label=done?'Вернуть чат во входящие':'Отметить чат обработанным';inboxAttr(entry.check,'title',label);inboxAttr(entry.check,'aria-label',label+': '+(link.textContent||'').trim().slice(0,180));
        const parent=inboxRowWrapper(link,entry,side);
        if(hide&&parent)wrappers.add(parent);
        if(!statuses.has(id))statuses.set(id,inboxStatus(id));const s=statuses.get(id),path=INBOX_STATUS_PATHS[s];
        if(path){
          if(!entry.badge){entry.badge=document.createElement('span');entry.badge.setAttribute('data-cg-inbox-status','');entry.badge.setAttribute('role','img');}
          if(entry.badge.parentElement!==link)link.append(entry.badge);
          if(entry.badge.getAttribute('data-state')!==s){entry.badge.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>';entry.badge.setAttribute('data-state',s);}
          const statusLabel=(id===currentChat()?'':'Последний известный статус: ')+(STATUS_LABELS[s]||s);
          inboxAttr(entry.badge,'aria-label',statusLabel);inboxAttr(entry.badge,'title',statusLabel);
        }else if(entry.badge){entry.badge.remove();entry.badge=null;}
      }
    }
    for(const [link,entry] of inboxRows)if(!found.has(link))removeInboxRow(link,entry);
    for(const parent of inboxWrappers)if(!wrappers.has(parent)){parent.removeAttribute('data-cg-inbox-wrapper-hidden');inboxWrappers.delete(parent);}
    for(const parent of wrappers){inboxAttr(parent,'data-cg-inbox-wrapper-hidden','true');inboxWrappers.add(parent);}
  }

  function applyTaskSize(){
    if(!taskBox)return;
    if(taskSize){taskBox.style.width=taskSize.width+'px';taskBox.style.height=taskSize.height+'px';}
    else{taskBox.style.removeProperty('width');taskBox.style.removeProperty('height');}
    const bar=actionControl?.shadowRoot?.querySelector('.workspace-bar');
    const maxHeight=Math.max(40,innerHeight-(bar?.offsetHeight||32)-(innerWidth<=520?44:8)-16);
    taskBox.style.setProperty('--task-max-height',(taskSize?maxHeight:Math.min(maxHeight,innerHeight*.65,540))+'px');
  }
  function bindTaskResize(handle){
    let drag=null;
    const resize=(width,height)=>{
      const r=taskBox.getBoundingClientRect();
      const maxW=Math.max(1,innerWidth-r.left-8),maxH=Math.max(1,innerHeight-r.top-8);
      taskSize={width:Math.round(Math.max(Math.min(240,maxW),Math.min(maxW,width))),height:Math.round(Math.max(Math.min(120,maxH),Math.min(maxH,height)))};
      applyTaskSize();positionActionControl();
    };
    const persist=()=>{if(taskSize)gmWrite(TASK_SIZE_KEY,taskSize);};
    handle.addEventListener('pointerdown',e=>{
      if(e.button!==0||!e.isPrimary||drag)return;
      try{handle.setPointerCapture(e.pointerId);}catch(_){return;}
      const r=taskBox.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX,y:e.clientY,width:r.width,height:r.height,moved:false};e.preventDefault();
    });
    handle.addEventListener('pointermove',e=>{
      if(!drag||e.pointerId!==drag.id)return;
      if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<2)return;
      drag.moved=true;resize(drag.width+e.clientX-drag.x,drag.height+e.clientY-drag.y);e.preventDefault();
    });
    const end=e=>{if(!drag||e.pointerId!==drag.id)return;const moved=drag.moved;drag=null;if(moved)persist();};
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(ev,end);
    handle.addEventListener('keydown',e=>{
      const steps={ArrowLeft:[-24,0],ArrowRight:[24,0],ArrowUp:[0,-24],ArrowDown:[0,24]};const step=steps[e.key];
      if(!step)return;e.preventDefault();const r=taskBox.getBoundingClientRect();resize(r.width+step[0],r.height+step[1]);persist();
    });
  }
  function loadTodo(id){const v=gmRead(TODO_PREFIX+id,null);return {text:typeof v?.text==='string'?v.text:'',history:Array.isArray(v?.history)?v.history:[],rev:typeof v?.rev==='string'?v.rev:''};}
  function saveTodo(id,text,expected,complete=false){
    const current=loadTodo(id);if(current.rev!==expected)return null;
    const next={text:complete?'':text,history:complete?[{text:current.text,at:Date.now()},...current.history]:current.history,rev:globalThis.crypto?.randomUUID?.()||String(Date.now())+Math.random()};
    if(!gmWrite(TODO_PREFIX+id,next)||loadTodo(id).rev!==next.rev)return null;return next;
  }
  function changeTodoHistory(id,index,expected,restore){
    const current=loadTodo(id);
    if(current.rev!==expected||!Number.isInteger(index)||index<0||index>=current.history.length)return 'conflict';
    if(restore&&current.text.trim())return 'occupied';
    const entry=current.history[index];
    if(restore&&(typeof entry?.text!=='string'||!entry.text.trim()))return 'invalid';
    const next={text:restore?entry.text:current.text,history:current.history.filter((_,i)=>i!==index),rev:globalThis.crypto?.randomUUID?.()||String(Date.now())+Math.random()};
    if(!gmWrite(TODO_PREFIX+id,next)||loadTodo(id).rev!==next.rev)return 'write';
    return 'ok';
  }
  let historyId=null, showClosedHistory=false;
  function renderTasks(force=false){
    if(!taskBox||taskBox.hidden)return;
    const sh=taskBox.getRootNode();if(!force&&sh.activeElement?.matches('input[type=text]'))return;
    const current=workspaceSnapshot();const rows=new Map();
    for(const t of tabInventory||[])rows.set(t.id,{...t,open:true});if(current)rows.set(current.id,{...current,open:true});
    if(typeof GM_listValues==='function')for(const k of GM_listValues()){if(!k.startsWith(TODO_PREFIX))continue;const id=k.slice(TODO_PREFIX.length),todo=loadTodo(id);if(!rows.has(id)&&(todo.text.trim()||todo.history.length)){const meta=gmRead(META_PREFIX+id,{});rows.set(id,{...meta,id,title:meta?.title||'Чат',url:meta?.url||location.origin+'/c/'+encodeURIComponent(id),open:false});}}
    const all=[...rows.values()].map(t=>({...t,todo:loadTodo(t.id)})).sort((a,b)=>Number(b.id===current?.id)-Number(a.id===current?.id)||Number(b.open)-Number(a.open)||a.title.localeCompare(b.title,'ru'));const archived=all.filter(t=>!t.open&&!t.todo.text.trim());const sorted=all.filter(t=>t.open||t.todo.text.trim()||showClosedHistory);
    const signature=JSON.stringify([historyId,showClosedHistory,archived.length,tabInventory!==null,sorted.map(({id,title,url,state,open,todo})=>[id,title,url,state,open,todo])]);if(!force&&signature===todoSignature)return;todoSignature=signature;
    const make=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
    const head=make('div','task-heading');head.append(make('strong','','Задачи по чатам'),make('span','task-count',String(all.filter(t=>t.todo.text.trim()).length)));const table=make('table','task-table');const tr=make('tr');tr.append(make('th','','Чат'),make('th','','Следующее действие'));const th=make('thead');th.append(tr);table.append(th);const body=make('tbody');table.append(body);const notice=make('div','task-notice');notice.setAttribute('role','status');
    let closedHeading=false;for(const t of sorted){if(!t.open&&!closedHeading){const hr=make('tr'),hc=make('td','task-muted','Закрытые чаты');hc.colSpan=2;hr.append(hc);body.append(hr);closedHeading=true;}const row=make('tr'),left=make('td'),right=make('td'),title=make('div','task-name',t.title);title.title=t.title;left.append(title);if(!t.open)left.append(make('span','task-muted',tabInventory===null?'Сохранённый чат':'Закрытая вкладка'));
      const actions=make('div','task-actions'),hist=make('button','task-icon');hist.type='button';hist.textContent='▤';hist.title='История задач'+(t.todo.history.length?' ('+t.todo.history.length+')':'');hist.setAttribute('aria-label',hist.title);hist.setAttribute('aria-expanded',String(historyId===t.id));hist.onclick=()=>{historyId=historyId===t.id?null:t.id;renderTasks(true);};actions.append(hist);
      try{const u=new URL(t.url,location.origin);if(u.origin===location.origin&&chatId(u.pathname)===t.id){const link=make('a','task-icon','↗');link.href=u.href;link.target='_blank';link.rel='noopener';link.title='Открыть чат в новой вкладке';link.setAttribute('aria-label',link.title);actions.append(link);}}catch(_){}left.append(actions);
      const field=make('div','task-field'),check=make('input');check.type='checkbox';check.setAttribute('aria-label','Завершить задачу: '+t.title);check.disabled=!t.todo.text.trim();const input=make('input');input.type='text';input.placeholder='Следующее действие…';input.value=t.todo.text;input.setAttribute('aria-label','Задача: '+t.title);let rev=t.todo.rev;
      input.addEventListener('input',()=>{if(!gmRead(META_PREFIX+t.id,null)&&t.url)gmWrite(META_PREFIX+t.id,{id:t.id,title:t.title,url:t.url,state:t.state||'idle'});const saved=saveTodo(t.id,input.value,rev);if(saved){rev=saved.rev;t.todo=saved;check.disabled=!saved.text.trim();head.querySelector('.task-count').textContent=String(all.filter(r=>r.todo.text.trim()).length);notice.textContent='';}else{notice.textContent='Задача изменилась в другой вкладке. Скопируй свой текст перед обновлением.';check.disabled=true;}});
      check.addEventListener('change',()=>{const saved=saveTodo(t.id,'',rev,true);if(!saved){check.checked=false;notice.textContent='Задача изменилась в другой вкладке.';return;}renderTasks(true);taskBox.querySelectorAll('input[type=text]')[sorted.indexOf(t)]?.focus();});field.append(check,input);right.append(field);row.append(left,right);body.append(row);
      if(historyId===t.id){const rr=make('tr'),td=make('td','task-history');td.colSpan=2;if(!t.todo.history.length)td.append(make('div','task-muted','Нет завершённых задач'));for(const [index,h] of t.todo.history.entries()){
        const item=make('div','task-history-item'),label=make('span','task-history-text','✓ '+String(h?.text||''));if(h?.at)label.title=new Date(h.at).toLocaleString('ru-RU');
        const run=restore=>{
          if(!restore&&!window.confirm('Удалить эту задачу из истории?'))return;
          const result=changeTodoHistory(t.id,index,rev,restore);
          if(result==='ok'){renderTasks(true);const status=taskContent.querySelector('.task-notice');if(status)status.textContent=restore?'Задача восстановлена.':'Задача удалена из истории.';}
          else if(result==='occupied')notice.textContent='В этом чате уже есть активная задача. Сначала заверши её или освободи поле. История не изменена.';
          else if(result==='invalid')notice.textContent='Невозможно восстановить пустую задачу.';
          else notice.textContent='Не удалось изменить историю: данные могли измениться в другой вкладке. Обнови список и повтори.';
        };
        const undo=make('button','task-icon task-history-undo','↶');undo.type='button';undo.title='Отменить выполнение';undo.setAttribute('aria-label',undo.title);undo.onclick=()=>run(true);
        const del=make('button','task-icon task-history-delete','×');del.type='button';del.title='Удалить из истории';del.setAttribute('aria-label',del.title);del.onclick=()=>run(false);
        item.append(label,undo,del);td.append(item);
      }rr.append(td);body.append(rr);}
    }
    taskContent.replaceChildren(head,table,notice);if(archived.length){const archive=make('button','task-archive',`${showClosedHistory?'Скрыть':'Показать'} историю закрытых (${archived.length})`);archive.type='button';archive.setAttribute('aria-expanded',String(showClosedHistory));archive.onclick=()=>{showClosedHistory=!showClosedHistory;if(!showClosedHistory&&archived.some(t=>t.id===historyId))historyId=null;renderTasks(true);};taskContent.append(archive);}if(tabInventory===null)taskContent.append(make('div','task-muted','Список открытых вкладок пока недоступен; показаны текущий чат и сохранённые задачи.'));
  }
  function syncTaskExpansion(){if(!taskBox)return;
    // Auto-open only when the left gutter is wide enough. A user's explicit choice wins.
    let enoughSpace=false;if(taskExpanded===null&&innerWidth>=1250){const main=document.querySelector('main,[role=main]');const content=main?.querySelector('article [data-message-author-role],article,[data-message-author-role]');const mr=main?.getBoundingClientRect(),cr=content?.getBoundingClientRect();const left=controlPosition?.x??((mr?.left||0)+16);enoughSpace=!!cr&&cr.left-left>=368;}
    const open=taskExpanded===null?enoughSpace:taskExpanded;const changed=taskBox.hidden===open;if(changed)taskBox.hidden=!open;const value=String(open);if(taskToggle.getAttribute('aria-expanded')!==value)taskToggle.setAttribute('aria-expanded',value);if(open){applyTaskSize();if(changed){todoSignature='';renderTasks();}}
  }

  function renderActionControl() {
    if(!actionControl){
      actionControl=document.createElement('div');actionControl.id='cg-tab-action-control';
      const sh=actionControl.attachShadow({mode:'open'});
      sh.innerHTML=`<style>
      :host{position:fixed;top:54px;left:16px;display:block;z-index:2147483001;pointer-events:none;color-scheme:light dark;font:13px/1.35 system-ui,sans-serif;color:var(--text-primary,CanvasText)}*{box-sizing:border-box}[hidden]{display:none!important}.workspace-bar{display:flex;align-items:center;gap:3px;flex-wrap:wrap;width:max-content;max-width:calc(100vw - 16px);pointer-events:auto}button,a.task-icon{border:0;background:transparent;color:inherit;font:inherit;border-radius:8px;cursor:pointer;min-height:32px;min-width:32px;display:inline-flex;align-items:center;justify-content:center;text-decoration:none;padding:4px 7px;white-space:nowrap}button:hover,a.task-icon:hover{background:color-mix(in srgb,currentColor 8%,transparent)}button:focus-visible,a:focus-visible,input:focus-visible{outline:2px solid #6489DA;outline-offset:2px}button:disabled{opacity:.42;cursor:default}button[aria-pressed=true]{background:color-mix(in srgb,#A21CAF 12%,transparent);color:var(--text-primary,CanvasText)}.workspace-bar svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}.grip{cursor:grab;touch-action:none;opacity:.65}.task-box{pointer-events:auto;background:var(--main-surface-primary,Canvas);color:var(--text-primary,CanvasText);width:min(360px,calc(100vw - 16px));max-width:calc(100vw - 16px);max-height:var(--task-max-height,calc(100vh - 100px));display:flex;flex-direction:column;overflow:hidden;border-radius:12px;box-shadow:0 6px 24px #0002,0 0 0 1px #8882;margin-top:8px;padding:0}.task-content{overflow:auto;min-height:0;flex:1;padding:12px}.task-resize{align-self:flex-end;min-height:20px!important;min-width:24px!important;height:20px;padding:0 4px!important;cursor:nwse-resize;touch-action:none;flex:none;opacity:.65}.task-resize svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round}.task-heading{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}.task-count,.task-muted{font-size:11px;color:var(--text-secondary,GrayText)}.task-table{table-layout:fixed;width:100%;border-collapse:collapse}.task-table th{text-align:left;font-size:11px;color:var(--text-secondary,GrayText);font-weight:500;padding:5px 3px}.task-table th:first-child{width:40%}.task-table td{border-top:1px solid #8882;padding:8px 3px;vertical-align:top;overflow-wrap:anywhere}.task-name{font-weight:550;overflow-wrap:anywhere}.task-actions{display:flex;gap:2px}.task-icon{min-width:28px!important;min-height:28px!important;padding:3px!important;font-size:14px}.task-field{display:flex;gap:5px;align-items:center}.task-field input[type=checkbox]{width:24px;height:24px;flex:none;accent-color:#438528}.task-field input[type=text]{min-width:0;width:100%;border:0;border-bottom:1px solid #8884;background:transparent;color:inherit;font:inherit;padding:5px 2px}.task-field input::placeholder{color:var(--text-secondary,GrayText);opacity:1}.task-history{background:color-mix(in srgb,currentColor 4%,transparent)}.task-history-item{padding:5px;display:flex;align-items:flex-start;gap:3px}.task-history-text{flex:1;min-width:0;overflow-wrap:anywhere;padding-top:5px}.task-history-undo,.task-history-delete{flex:none}.task-history-delete:hover{color:#b91c1c}.task-notice{font-size:12px;overflow-wrap:anywhere}.task-notice:empty{display:none}.task-archive{font-size:12px;color:var(--text-secondary,GrayText);margin-top:5px}@media(max-width:520px){.task-box{margin-top:44px}}#cg-tab-settings-button{color:light-dark(#74488b,#c6a5d7)}
      </style><div class="workspace-bar"><button type="button" class="grip" title="Переместить панель" aria-label="Переместить панель"><svg viewBox="0 0 24 24"><path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke-width="3"/></svg></button><button type="button" id="cg-tab-manual" aria-label="Надо подумать" aria-pressed="false">${BRAIN_SVG}</button><button id="cg-tab-settings-button" type="button" title="Настройки уведомлений" aria-label="Настройки уведомлений"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/></svg></button><button id="cg-tab-rename" type="button" title="Переименовать вкладку" aria-label="Переименовать вкладку"><svg viewBox="0 0 24 24"><path d="m4 16 12-12 4 4L8 20H4zM14 6l4 4"/></svg></button><button id="cg-tab-task-toggle" type="button" title="Задачи по чатам" aria-label="Задачи по чатам" aria-expanded="false"><svg viewBox="0 0 24 24"><path d="m3 6 2 2 3-4m-5 9 2 2 3-4m-5 9 2 2 3-4M11 6h10M11 13h10M11 20h10"/></svg></button><span id="cg-workspace-auto-slot"></span></div><section class="task-box" aria-label="Задачи по чатам" hidden><div class="task-content"></div><button type="button" class="task-resize" aria-label="Изменить размеры окна задач" title="Изменить размеры окна задач (перетащи угол или используй стрелки)"><svg viewBox="0 0 16 16"><path d="M4 13L13 4M8 13l5-5M12 13l1-1"/></svg></button></section>`;
      taskBox=sh.querySelector('.task-box');taskContent=sh.querySelector('.task-content');bindTaskResize(sh.querySelector('.task-resize'));taskToggle=sh.getElementById('cg-tab-task-toggle');taskToggle.onclick=()=>{taskExpanded=taskBox.hidden;gmWrite(OPEN_KEY,taskExpanded);syncTaskExpansion();updateWorkspaceInventory();positionActionControl();};
      sh.getElementById('cg-tab-rename').onclick=()=>{renameTab();updateWorkspaceInventory();};
      bindControlDrag(sh);
      sh.getElementById('cg-tab-manual').addEventListener('click',toggleAction);
      sh.getElementById('cg-tab-settings-button').addEventListener('click',openSettings);
    }
    if(!actionControl.isConnected)document.documentElement.append(actionControl);
    syncTaskExpansion();
    positionActionControl();
    const b=actionControl.shadowRoot.getElementById('cg-tab-manual');const active=state==='action',enabled=canMarkAction();
    actionControl.shadowRoot.getElementById('cg-tab-rename').disabled=!currentChat();
    const label=active?'Снять отметку «Надо подумать»':enabled?'Надо подумать':'Надо подумать — доступно после завершения ответа';
    if(b.disabled===enabled)b.disabled=!enabled;
    if(b.getAttribute('aria-pressed')!==String(active))b.setAttribute('aria-pressed',String(active));
    if(b.title!==label)b.title=label;
    if(b.getAttribute('aria-label')!==label)b.setAttribute('aria-label',label);
  }
  function toggleAction() {
    if(route!==location.pathname) scan();
    // The foreground interaction already acknowledges a green answer; menu commands
    // can be invoked without a pointer event inside the document.
    if(state==='done'&&foreground()) acknowledge();
    if(!canMarkAction()) { alert('Отметка доступна в сохранённом чате после завершения ответа.'); return; }
    const removing=state==='action';
    if(!storeAction(!removing)) { alert('Не удалось сохранить отметку. Открой сохранённый чат.'); return; }
    // Keep the automatic wait signal independent of the manual visual state.
    // On removal, restore the waiting state if the completed answer still requires action.
    const pair=currentPair();
    setState(removing?(pair.matching&&pair.ready&&waitingMarker(pair.assistant?.el)?'awaiting':'viewed'):'action');
  }
  function renderTitle() {
    if(appliedTitle===null||document.title!==appliedTitle) baseTitle=document.title;
    const displayTitle=readAlias()||baseTitle;
    const local=state==='done'||state==='awaiting'?state:null;
    const localLabel=STATUS_LABELS[state]||'';
    const restingTitle=prefs.titleMode==='name'||(prefs.titleMode==='active'&&!document.hidden)?displayTitle:(prefs.titleMode==='status'||prefs.titleMode==='active')?(localLabel||displayTitle):localLabel?localLabel+' | '+displayTitle:displayTitle;
    const remote=prefs.allTabs?remoteNotices:[];
    const all=local?[local,...remote]:remote;
    const kind=all.includes('awaiting')?'awaiting':all.includes('done')?'done':null;
    let title=restingTitle;
    if(leaving){title=displayTitle;blinkSignature='';}
    else if(!prefs.blink||prefs.intensity==='quiet'||!kind){blinkSignature='';}
    else {
      const count=all.filter(x=>x===kind).length;
      const label=STATUS_LABELS[kind]+(local!==kind?' · другой чат':'')+(count>1?` (${count})`:'');
      const signature=kind+':'+count+':'+local;
      if(signature!==blinkSignature){blinkSignature=signature;blinkStart=Date.now();}
      const elapsed=Date.now()-blinkStart;
      if(!(prefs.titleMode==='active'&&!document.hidden)&&(prefs.intensity==='persistent'||elapsed<6000))title=Math.floor(elapsed/1000)%2===0?(prefs.titleMode==='status'||(prefs.titleMode==='active'&&document.hidden)?label:label+' | '+displayTitle):restingTitle;
    }
    if(document.title!==title)document.title=title;
    appliedTitle=title;
  }
  let settingsHost=null, refreshSettingsView=()=>{};
  function updatePrefs(patch) {
    prefs=normalizeSettings({...prefs,...patch});
    gmWrite(SETTINGS_KEY,prefs); gmWrite('sound',prefs.sound);
    if(!prefs.sound) stopChime();
    syncNotice(); collectNotices(); renderTitle(); refreshSettingsView();
  }
  function refreshNotifications() {
    const next=normalizeSettings(gmRead(SETTINGS_KEY,prefs));
    if(JSON.stringify(next)!==JSON.stringify(prefs)) {
      prefs=next; if(!prefs.sound) stopChime(); refreshSettingsView();
    }
    readAlias(true); syncNotice(); collectNotices(); renderTitle(); refreshTabControls();
  }
  let refreshTabControls=()=>{};
  function openSettings() {
    if(settingsHost?.isConnected) { settingsHost.shadowRoot.querySelector('#close')?.focus();return; }
    settingsHost=document.createElement('div'); settingsHost.id='cg-tab-notification-settings';
    const sh=settingsHost.attachShadow({mode:'open'});
    sh.innerHTML=`<style>
      :host{position:fixed;inset:0;z-index:2147483647;font-family:system-ui,sans-serif;color:#222;color-scheme:light dark}
      .backdrop{position:absolute;inset:0;display:grid;place-items:center;background:#0006;padding:16px;box-sizing:border-box}
      .panel{box-sizing:border-box;width:min(440px,100%);max-height:90vh;overflow:auto;background:#fff;color:#222;border:1px solid #aaa7;border-radius:16px;padding:20px;box-shadow:0 10px 40px #0004;font-size:14px;line-height:1.4}
      @media(prefers-color-scheme:dark){.panel{background:#202020;color:#eee}button,select{background:#333;color:#eee;border-color:#777}}
      header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:14px}h2{font-size:18px;margin:0;font-weight:650}
      .line{display:flex;align-items:center;gap:8px;margin:10px 0}.line input[type=range]{flex:1;min-width:80px;accent-color:#438528}.line output{min-width:48px;text-align:right;font-variant-numeric:tabular-nums}
      label.check{display:flex;align-items:center;gap:8px;margin:12px 0}input[type=checkbox]{accent-color:#438528}
      .tone{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;margin:6px 0 12px}select,button{font:inherit;padding:7px 9px;border:1px solid #8888;border-radius:8px}button{cursor:pointer}select{min-width:0;width:100%}
      p{margin:10px 0;color:inherit;opacity:.76;font-size:12px}hr{border:0;border-top:1px solid #8885;margin:14px 0}#message{min-height:1.4em}
      </style><div class="backdrop"><section class="panel" role="dialog" aria-modal="true" aria-labelledby="heading"><header><h2 id="heading">Уведомления ChatGPT</h2><button id="close" type="button" aria-label="Закрыть">✕</button></header>
      <label class="check"><input id="sound" type="checkbox">Звук</label><label class="line" for="volume">Громкость <input id="volume" type="range" min="0" max="100" step="5"><output id="volumeText"></output></label>
      <label for="done">Ответ готов</label><div class="tone"><select id="done"></select><button id="previewDone" type="button">▶ Слушать</button></div>
      <label for="awaiting">Требуется действие</label><div class="tone"><select id="awaiting"></select><button id="previewWait" type="button">▶ Слушать</button></div>
      <label class="check"><input id="activeSound" type="checkbox">Звук и в активной вкладке</label>
      <p>Прослушивание работает по нажатию, даже если уведомления выключены. Громкость зависит также от микшера системы.</p><hr>
      <label class="check"><input id="blink" type="checkbox">Мигание заголовка вкладки</label><label for="intensity">Интенсивность уведомлений</label><select id="intensity"><option value="quiet">Без мигания · значок</option><option value="brief">Кратко · 6 секунд</option><option value="persistent">До просмотра</option></select><label for="titleMode">Подпись вкладки</label><select id="titleMode"><option value="name">Название · статус в значке</option><option value="both">Статус и название</option><option value="status">Только статус</option><option value="active">Название активной, статус фоновых</option></select><label class="check"><input id="allTabs" type="checkbox">Оповещать во всех вкладках ChatGPT</label>
      <hr><div class="line"><button id="renameTab" type="button">Переименовать вкладку</button><button id="resetTitle" type="button">Сбросить имя</button></div><div class="line"><button id="manualAction" type="button" style="display:inline-flex;align-items:center;gap:6px"><span style="display:inline-flex;width:18px;height:18px">${BRAIN_SVG}</span><span id="manualActionLabel">Надо подумать</span></button></div><p id="tabInfo"></p><label class="check"><input id="inboxEnabled" type="checkbox">Инбокс в боковой панели</label><p>Обработанные чаты скрываются только визуально. История ChatGPT не изменяется.</p>
      <p>Пурпурная отметка «Надо подумать» — ручная, доступна также при ожидании действия. Снимается вручную или при новой генерации; сама не запускает звук. Синяя точка — непрочитанный ответ; после просмотра значок приглушается. Красное ожидание — до нового запроса в исходном чате или ручной отметки; при её снятии ожидание возвращается, если ответ всё ещё требует действия. Другие вкладки не меняют свой цвет и не дублируют звук. Настройки сохраняются автоматически.</p><p id="message" role="status" aria-live="polite"></p></section></div>`;
    document.documentElement.append(settingsHost);
    const el=id=>sh.getElementById(id);
    for(const id of ['done','awaiting']) for(const [key,m] of Object.entries(MELODIES)) { const opt=document.createElement('option');opt.value=key;opt.textContent=m.name;el(id).append(opt); }
    refreshSettingsView=()=>{
      for(const id of ['sound','blink','allTabs','activeSound']) el(id).checked=prefs[id];
      el('volume').value=String(prefs.volume);el('volumeText').textContent=prefs.volume+'%';
      for(const id of ['done','awaiting']) el(id).value=prefs[id];
      el('intensity').value=prefs.intensity;el('titleMode').value=prefs.titleMode;el('allTabs').disabled=!prefs.blink||prefs.intensity==='quiet';el('intensity').disabled=!prefs.blink;
    };
    refreshTabControls=()=>{
      el('renameTab').disabled=!currentChat();
      el('resetTitle').disabled=!currentChat()||!readAlias();
      el('inboxEnabled').checked=gmRead(INBOX_ENABLED,true)!==false;
      el('manualAction').disabled=!canMarkAction();
      el('manualActionLabel').textContent=state==='action'?'Снять отметку':'Надо подумать';
      el('manualAction').style.color=state==='action'?'#A21CAF':'';
      el('tabInfo').textContent=readAlias()?'Имя вкладки: '+readAlias():'Используется исходное имя чата.';
    };
    el('renameTab').addEventListener('click',()=>{renameTab();refreshTabControls();});
    el('resetTitle').addEventListener('click',()=>{if(!saveAlias(''))alert('Не удалось восстановить имя.');refreshTabControls();});
    el('manualAction').addEventListener('click',()=>{toggleAction();refreshTabControls();});
    el('inboxEnabled').addEventListener('change',()=>{gmWrite(INBOX_ENABLED,el('inboxEnabled').checked);renderInbox();refreshTabControls();});
    refreshSettingsView(); refreshTabControls();
    for(const id of ['sound','blink','allTabs','activeSound']) el(id).addEventListener('change',()=>{updatePrefs({[id]:el(id).checked});if(id==='sound'&&prefs.sound)unlockAudio();});
    el('volume').addEventListener('input',()=>updatePrefs({volume:Number(el('volume').value)}));
    for(const id of ['intensity','titleMode'])el(id).addEventListener('change',()=>updatePrefs({[id]:el(id).value}));
    for(const id of ['done','awaiting']) el(id).addEventListener('change',()=>updatePrefs({[id]:el(id).value}));
    for(const [id,kind] of [['previewDone','done'],['previewWait','awaiting']]) el(id).addEventListener('click',()=>unlockAudio(true).then(()=>{const ok=chime(kind,true);el('message').textContent=ok?'Прослушивание':prefs.volume===0?'Громкость 0%':'Звук не разрешён браузером. Нажми ещё раз.';}));
    function close(){settingsHost?.remove();settingsHost=null;refreshSettingsView=()=>{};refreshTabControls=()=>{};}
    el('close').addEventListener('click',close);sh.querySelector('.backdrop').addEventListener('click',e=>{if(e.target===sh.querySelector('.backdrop'))close();});
    sh.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}});
    el('close').focus();
  }
  function iconFor(s) {
    if (iconCache.has(s)) return iconCache.get(s);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const c = canvas.getContext('2d');
    if (!c) return null;
    c.fillStyle = ICON_COLORS[s];
    c.beginPath(); c.arc(16, 16, s==='done'?9:s==='viewed'?12:15, 0, 2 * Math.PI); c.fill();
    if(s==='done'){const url=canvas.toDataURL('image/png');iconCache.set(s,url);return url;}
    if(s==='action'){c.save();c.translate(4,4);c.strokeStyle='#fff';c.lineWidth=1.8;c.lineCap='round';c.lineJoin='round';c.stroke(new Path2D(BRAIN_PATH));c.restore();const url=canvas.toDataURL('image/png');iconCache.set(s,url);return url;}
    c.strokeStyle = s === 'running' ? '#40320A' : '#fff'; c.lineWidth = 3; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath();
    if (s === 'running') {
      c.moveTo(16, 7); c.lineTo(16, 16); c.lineTo(23, 20);
    } else if (s === 'done') {
      c.moveTo(8, 16); c.lineTo(14, 22); c.lineTo(24, 10);
    } else if (s === 'awaiting') {
      c.moveTo(16, 7); c.lineTo(16, 17); c.moveTo(16, 23); c.lineTo(16, 23.1);
    } else if (s === 'viewed') {
      c.moveTo(6, 16); c.quadraticCurveTo(16, 4, 26, 16);
      c.quadraticCurveTo(16, 28, 6, 16); c.closePath();
      c.moveTo(19, 16); c.arc(16, 16, 3, 0, 2 * Math.PI);
    } else {
      c.moveTo(12, 9); c.lineTo(12, 23); c.moveTo(20, 9); c.lineTo(20, 23);
    }
    c.stroke();
    const url = canvas.toDataURL('image/png'); iconCache.set(s, url); return url;
  }
  function renderIcons() {
    const displayState = Date.now() < diagnosticUntil ? diagnosticState : state;
    if (displayState === 'idle') {
      for (const [link, saved] of icons) {
        if (link.isConnected && link.getAttribute('href') === saved.applied) {
          if (saved.href === null) link.removeAttribute('href'); else link.setAttribute('href', saved.href);
          if (saved.type === null) link.removeAttribute('type'); else link.setAttribute('type', saved.type);
          if (saved.sizes === null) link.removeAttribute('sizes'); else link.setAttribute('sizes', saved.sizes);
        }
      }
      icons.clear(); ownedIcon?.remove(); ownedIcon = null; return;
    }
    const url = iconFor(displayState); if (!url || !document.head) return;
    for (const link of icons.keys()) if (!link.isConnected) icons.delete(link);
    const links = [...document.head.querySelectorAll(ICON)].filter(l => l !== ownedIcon);
    for (const link of links) {
      const href = link.getAttribute('href'), type = link.getAttribute('type');
      let saved = icons.get(link);
      if (!saved || href !== saved.applied) {
        saved = {href, type, sizes: link.getAttribute('sizes'), applied: null}; icons.set(link, saved);
      }
      saved.applied = url;
      if (href !== url) link.setAttribute('href', url);
      if (type !== 'image/png') link.setAttribute('type', 'image/png');
      if (link.getAttribute('sizes') !== '32x32') link.setAttribute('sizes', '32x32');
    }
    if (!ownedIcon?.isConnected) {
      ownedIcon = document.createElement('link'); ownedIcon.rel = 'icon'; ownedIcon.type = 'image/png';
      ownedIcon.setAttribute('sizes', '32x32'); ownedIcon.setAttribute('data-cg-tab-status', VERSION);
    }
    if (ownedIcon.getAttribute('href') !== url) ownedIcon.setAttribute('href', url);
    // Last matching icon wins when size/type are equally suitable.
    if (document.head.querySelectorAll(ICON)[document.head.querySelectorAll(ICON).length - 1] !== ownedIcon) document.head.append(ownedIcon);
  }

  function render() {
    try { renderIcons(); syncNotice(); renderTitle(); renderActionControl(); } catch (e) { lastError = String(e); }
  }
  function setState(next) { state = next; render(); refreshTabControls(); }
  function visible(el) {
    if (!el || el.closest('[hidden],[aria-hidden="true"]')) return false;
    // Background tabs can be throttled; no reliance on viewport intersection.
    const css = getComputedStyle(el);
    return css.display !== 'none' && css.visibility !== 'hidden' && el.getClientRects().length > 0;
  }
  function isStop(el) {
    if (!el) return false;
    if (el.matches(STOP_EXACT) || el.getAttribute('data-testid') === 'stop-button') return true;
    if (!el.closest(COMPOSER) && el.id !== 'composer-submit-button') return false;
    return ['aria-label','title','data-tooltip','data-state-label'].some(a => STOP_LABEL.test((el.getAttribute(a) || '').trim())) || STOP_LABEL.test((el.textContent || '').trim());
  }
  function stopButton() {
    const exact = [...document.querySelectorAll(STOP_EXACT + ',[data-testid="stop-button"]')].find(visible);
    if (exact) return exact;
    const candidates = new Set(document.querySelectorAll('#composer-submit-button'));
    for (const container of document.querySelectorAll(COMPOSER)) for (const el of container.querySelectorAll(CONTROL)) candidates.add(el);
    return [...candidates].find(el => isStop(el) && visible(el)) || null;
  }
  function lastTurn(selector) {
    const els = [...document.querySelectorAll(selector)];
    const el = els[els.length-1];
    if (!el) return null;
    const parent = el.closest('[data-turn-id], [data-turn-id-container], section[data-turn]');
    const id = el.getAttribute('data-message-id') || parent?.getAttribute('data-turn-id') || parent?.getAttribute('data-turn-id-container');
    return {el, key: id || el, scope: parent || el.closest('article') || el};
  }
  function currentPair() {
    let rails=[...document.querySelectorAll('[data-rail-chat-transcript]')].filter(el=>!el.closest('[hidden],[aria-hidden="true"]'));
    if(!rails.length) rails=[...document.querySelectorAll('[data-chatgpt-conversation-selection-target]')].filter(el=>!el.closest('[hidden],[aria-hidden="true"]')&&el.querySelector('[data-turn-key]'));
    if (rails.length) {
      if (rails.length !== 1) return {user:null, assistant:null, matching:false, ready:false};
      const rail = rails[0];
      const wraps = [...rail.querySelectorAll('[data-turn-key]')].filter(w=>!w.parentElement?.closest('[data-turn-key]')&&!w.closest('[hidden],[aria-hidden="true"]'));
      const ranked=wraps.map((w,i)=>({w,i,y:(w.closest('[data-virtualized-turn]')||w).getBoundingClientRect().top})).sort((a,b)=>a.y-b.y||a.i-b.i).map(x=>x.w);
      const own=(w,sel)=>[...w.querySelectorAll(sel)].filter(e=>e.closest('[data-turn-key]')===w&&!e.closest('[hidden],[aria-hidden="true"]'));
      const w=ranked.filter(x=>own(x,'[data-user-message-bubble]').length).at(-1);
      if(!w||own(w,'[data-user-message-bubble]').length!==1)return {user:null,assistant:null,matching:false,ready:false};
      const u=own(w,'[data-user-message-bubble]')[0],id=w.getAttribute('data-turn-key');
      const user={el:u,scope:u,key:id?'rail:user:'+id:u};
      const segment=[w];
      for(let i=ranked.indexOf(w)+1;i<ranked.length;i++){
        if(own(ranked[i],'[data-user-message-bubble]').length)break;
        const prev=segment.at(-1).closest('[data-virtualized-turn]')||segment.at(-1);
        const next=ranked[i].closest('[data-virtualized-turn]')||ranked[i];
        if(prev.nextElementSibling!==next)break;
        segment.push(ranked[i]);
      }
      const a=segment.flatMap(x=>own(x,'[data-chatgpt-assistant-response],[data-final-response]').filter(e=>!e.parentElement?.closest('[data-chatgpt-assistant-response],[data-final-response]')||!x.contains(e.parentElement.closest('[data-chatgpt-assistant-response],[data-final-response]')))).at(-1);
      const body=a?.querySelector('[data-response-body]')||a?.querySelector('[data-dil-response]');
      const matching=!!a&&!!(u.compareDocumentPosition(a)&Node.DOCUMENT_POSITION_FOLLOWING);
      const aw=a?.closest('[data-turn-key]'), aid=aw?.getAttribute('data-turn-key');
      const userState=w.querySelector('[data-talvt-turn-state]')?.getAttribute('data-talvt-turn-state');
      const answerState=aw?.querySelector('[data-talvt-turn-state]')?.getAttribute('data-talvt-turn-state');
      const complete=answerState==='complete'&&(aw===w||!userState||userState==='complete');
      const final=!!body&&a.hasAttribute('data-final-response')&&a.getAttribute('data-final-response')!=='false';
      const assistant=matching?{el:body||a,scope:a,key:aid?'rail:assistant:'+aid:a}:null;
      return {user,assistant,matching,rail:true,inProgress:!complete,ready:matching&&complete&&final&&!!cleanText(body)};
    }
    const user=lastTurn(USER), assistant=lastTurn(ASSISTANT);
    const matching=!!user&&!!assistant&&!user.el.contains(assistant.el)&&!assistant.el.contains(user.el)&&!!(user.el.compareDocumentPosition(assistant.el)&Node.DOCUMENT_POSITION_FOLLOWING);
    return {user,assistant,matching,ready:matching&&!!assistant.scope.querySelector(COMPLETE)};
  }
  function streaming(assistant) {
    return assistant && (assistant.scope.matches(STREAM) || assistant.scope.querySelector(STREAM));
  }
  const chatId = path => path.match(/\/c\/([^/]+)/)?.[1] || null;
  function begin(reason, fallback, assistantKey) {
    clearSavedAction();
    returnInbox(currentChat());
    cancelled = false; absentSince = null; seenBusy = !fallback; fallbackRunning = fallback;
    startingAssistant = assistantKey; source = reason; userAt = Date.now();
    const a=currentPair().assistant; waitCandidate=null; waitSince=null; initialAnswerKey=a?.key||null; initialAnswerText=cleanText(a?.el);
    runToken=String(Date.now())+'-'+(++runSerial); setState('running'); publish('running');
  }
  function scan() {
    pending = null; scanCount++;
    const now = Date.now(), pair = currentPair(), {user, assistant} = pair;
    const userKey = user?.key || null, assistantKey = assistant?.key || null;
    const nextRoute = location.pathname;
    if (nextRoute !== route) {
      const sameChat = chatId(route) && chatId(route) === chatId(nextRoute);
      const firstResponse = !chatId(route) && !!chatId(nextRoute) && (state === 'running' || now - sendAt < 15000);
      route = nextRoute;
      if (!sameChat && !firstResponse) {
        absentSince = null; cancelled = false; ignoredStop = previousStop; seenBusy = false; fallbackRunning = false;
        sendAt = 0; lastUser = userKey; lastAssistant = assistantKey; source = ''; waitCandidate=null; waitSince=null; setState(savedAction()?'action':'idle'); runToken=''; publish('idle');
      }
    }
    const stop = stopButton(), stream = !!streaming(assistant);
    const newUser = !!userKey && userKey !== lastUser && (lastUser !== null || (sendAt > 0 && now - sendAt < 15000));
    const priorAssistant = lastAssistant;
    lastUser = userKey; lastAssistant = assistantKey;
    previousStop = stop || null;
    if (ignoredStop && stop === ignoredStop) { render(); return; }
    ignoredStop = null;
    if (stop || stream) {
      waitCandidate=null; waitSince=null;
      if (state !== 'running') begin(stop ? 'stop-control' : 'stream-marker', false, priorAssistant);
      absentSince = null; seenBusy = true; sendAt = 0; if (stop) source = 'stop-control'; else source = 'stream-marker';
    } else if (newUser && state !== 'running' && sendAt > 0 && now - sendAt < 15000) {
      begin('new-user-turn', true, priorAssistant);
      sendAt = 0;
    } else if (state === 'running') {
      // A fallback-only request is not complete just because no stop control was detected.
      const newAnswerReady = !!assistant && assistantKey !== startingAssistant && pair.ready;
      const completed = cancelled || (!pair.inProgress && (pair.rail ? pair.ready&&(seenBusy||newAnswerReady) : (seenBusy||newAnswerReady)));
      if (completed) {
        absentSince ??= now;
        if (now - absentSince >= quietMs) {
          absentSince = null; fallbackRunning = false;
          const requiresUser=!cancelled && pair.matching && (!pair.rail || pair.ready) && waitingMarker(assistant?.el);
          setState(cancelled ? 'stopped' : requiresUser ? 'awaiting' : 'done');
          if(!cancelled&&assistant&&(assistant.key!==initialAnswerKey||cleanText(assistant.el)!==initialAnswerText))returnInbox(currentChat());
          publish(cancelled?'stopped':'done',user,assistant);
          if (!cancelled && (!foreground() || prefs.activeSound)) chime(requiresUser?'awaiting':'done');
        }
      } else {
        absentSince = null;
        // No fabricated success if the fallback cannot observe the new response.
        if (now - userAt > 30 * 60 * 1000) { fallbackRunning = false; source = 'completion-not-detected'; setState('idle'); publish('idle'); }
      }
    }
    // A finished historical/rail answer can be mounted after the status script starts.
    // Require a matched, explicit completed pair and quiet marker; do not infer a stop from a partial response.
    if (!stop && !stream && state!=='running' && state!=='stopped' && state!=='awaiting' && state!=='action' && !cancelled && pair.ready && waitingMarker(assistant?.el)) {
      const token=assistantKey;
      if (waitCandidate!==token) { waitCandidate=token; waitSince=now; }
      else if (waitSince!==null && now-waitSince>=quietMs) {
        clearSavedAction(); setState('awaiting'); publish('done',user,assistant);
      }
    } else { waitCandidate=null; waitSince=null; }
    render(); refreshTabControls();
  }
  function schedule() {
    if (pending === null) pending = setTimeout(scan, 75);
  }
  function acknowledge() {
    if (!foreground()) return;
    if (state === 'done') setState('viewed');
    else if (state === 'stopped') setState('idle');
  }
  document.addEventListener('click', e => {
    const target = e.target instanceof Element ? e.target.closest(CONTROL + ',[data-testid="stop-button"]') : null;
    if (isStop(target)) cancelled = true;
    else if (target?.matches(SEND)) { sendAt = Date.now(); schedule(); }
  }, true);
  for (const event of ['pointerdown','keydown']) document.addEventListener(event, e => {
    if (e.isTrusted) { unlockAudio(); acknowledge(); }
  }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target instanceof Element && e.target.closest('#prompt-textarea,[contenteditable="true"][role="textbox"]')) { sendAt = Date.now(); schedule(); }
  }, true);
  document.addEventListener('cg-go-send-intent',()=>{sendAt=Date.now();schedule();});
  document.addEventListener('submit', e => { if (e.target instanceof Element && e.target.querySelector('#prompt-textarea')) { sendAt = Date.now(); schedule(); } }, true);
  document.addEventListener('securitypolicyviolation', e => { if (e.effectiveDirective === 'img-src' && /^(data|blob):?/i.test(e.blockedURI || '')) iconBlocked = true; });
  window.addEventListener('focus', () => { acknowledge(); renderTitle(); schedule(); });
  window.addEventListener('blur',renderTitle);
  document.addEventListener('visibilitychange', () => { acknowledge(); renderTitle(); schedule(); });
  window.addEventListener('popstate', schedule);
  new MutationObserver(schedule).observe(root, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['data-testid','aria-label','aria-hidden','hidden','class','style','href','rel','type','sizes','title','data-tooltip','data-is-streaming','data-streaming','data-message-author-role','data-turn','data-message-id','data-turn-id','data-turn-key','data-talvt-turn-state','data-final-response','data-response-body']});
  setInterval(schedule, 500);
  GM_registerMenuCommand('Переименовать вкладку', renameTab);
  GM_registerMenuCommand('Нужно действие / снять отметку', toggleAction);
  GM_registerMenuCommand('Настройки уведомлений: звук, мелодии, мигание', openSettings);
  GM_registerMenuCommand('Вернуть кнопки уведомлений под заголовок', resetControlPosition);
  GM_registerMenuCommand('Звук: включить', () => { updatePrefs({sound:true}); unlockAudio(); });
  GM_registerMenuCommand('Звук: выключить', () => { updatePrefs({sound:false}); });
  GM_registerMenuCommand('Проверить звук (после клика в чате)', () => { unlockAudio(true).then(()=>chime('done',true)); });
  setInterval(()=>{refreshNotifications();updateWorkspaceInventory();},2000);
  setTimeout(updateWorkspaceInventory,200);
  setInterval(renderTitle,500);
  window.addEventListener('pagehide',()=>{leaving=true;clearOwnNotice();if(tabObject&&typeof GM_saveTab==='function'){try{tabObject.cgWorkspace=null;GM_saveTab(tabObject);}catch(_){}}lastTabSnapshot='';renderTitle();});
  window.addEventListener('pageshow',()=>{leaving=false;refreshNotifications();updateWorkspaceInventory();schedule();});
  GM_registerMenuCommand('Проверить индикатор (8 секунд)', () => {
    diagnosticState = 'running'; diagnosticUntil = Date.now() + 8000; render();
    setTimeout(schedule, 8100);
  });
  GM_registerMenuCommand('Диагностика: скопировать состояние', () => {
    const stop = stopButton(), assistant = currentPair().assistant;
    const controls = [...document.querySelectorAll(CONTROL)].filter(el => visible(el) && (el.closest(COMPOSER) || el.id === 'composer-submit-button' || isStop(el))).slice(-20).map(el => ({id: el.id || '', testid: el.getAttribute('data-testid') || '', label: el.getAttribute('aria-label') || '', title: el.getAttribute('title') || ''}));
    const data = JSON.stringify({version:VERSION, state, source, inbox:{enabled:gmRead(INBOX_ENABLED,true)!==false,mode:inboxMode,rows:inboxRows.size,error:inboxError}, scans:scanCount, stop:!!stop, stream:!!streaming(assistant), newTurnFallback:fallbackRunning, iconLinks:document.head.querySelectorAll(ICON).length, ownIcon:!!ownedIcon?.isConnected, iconBlocked, titlePrefix:document.title.match(prefix)?.[0]?.trim() || '', lastError, sound:prefs.sound, notificationSettings:prefs, remoteNoticeCount:remoteNotices.length, audioState:audio?.state || 'not-initialized', controls}, null, 2);
    try { GM_setClipboard(data, 'text'); alert('Диагностика скопирована. Вставь её в чат.'); } catch (_) { alert(data); }
  });
  if(savedAction()) setState('action');
  publish('idle');
  lastUser = currentPair().user?.key || null; lastAssistant = currentPair().assistant?.key || null;
  refreshNotifications();
  scan();
})();
