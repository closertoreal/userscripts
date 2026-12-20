// ==UserScript==
// @name         ChatGPT — статус ответа во вкладке
// @namespace    local.chatgpt.tab-status
// @version      1.2.18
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
  const STATUS_LABELS=Object.freeze({running:'В работе',done:'Прочитать',viewed:'Прочитано',stopped:'Остановлено',awaiting:'Ждёт действия',action:'Надо подумать',processed:'Отработано'});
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
  const VERSION = '1.2.18';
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
    const visual=displayStatus();
    const kind=visual==='done'||visual==='awaiting'?visual:null;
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
        const nid=typeof n.token==='string'?n.token.match(/\/c\/([A-Za-z0-9_-]+)(?:\/|:|$)/)?.[1]:null;
        if(nid&&inboxRecord(nid))continue;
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
  // Manual organization is independent of successful response completion.
  // Preserve the live-generation guard used by every manual status control.
  function canMarkAction() {
    const id=currentChat();
    return validInboxId(id)&&!chatBusy(id);
  }
  // Preserve legacy coordinates; default the new vertical toolbar to its dock.
  const CONTROL_POSITION_KEY='tab-status-control-position-v2';
  const savedPosition=gmRead(CONTROL_POSITION_KEY,null);
  let controlPosition=savedPosition&&Number.isFinite(savedPosition.x)&&Number.isFinite(savedPosition.y)?savedPosition:null;
  let actionControl=null, controlDrag=null, suppressClickUntil=0;
  function positionActionControl() {
    if(!actionControl?.isConnected)return;
    const vw=window.innerWidth,vh=window.innerHeight;
    const clamp=(n,max)=>Math.max(8,Math.min(Math.max(8,max-8),n));
    const w=actionControl.offsetWidth||36,h=actionControl.offsetHeight||36;
    let x,y;
    if(controlPosition){x=controlPosition.x;y=controlPosition.y;}
    else {
      const area=el=>visible(el)&&!el.closest('aside,nav,[data-testid="sidebar"]')&&el.getBoundingClientRect().width>180;
      const header=['#page-header','[data-testid="conversation-header"]','main header','header[role="banner"]','header'].map(sel=>[...document.querySelectorAll(sel)].find(el=>area(el)&&el.getBoundingClientRect().top<100&&el.getBoundingClientRect().bottom>0)).find(Boolean);
      const main=[...document.querySelectorAll('main,[role="main"]')].find(area);
      const hr=header?.getBoundingClientRect(), mr=main?.getBoundingClientRect();
      const side=[...document.querySelectorAll('aside,[data-testid="sidebar"],#stage-sidebar,#stage-slideover-sidebar')].filter(visible).map(el=>el.getBoundingClientRect()).filter(r=>r.left<40&&r.right>40&&r.right<vw*.65);
      x=Math.max(hr?.left||0,mr?.left||0,...side.map(r=>r.right),0)+4;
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
    const content=document.querySelector('main article,main [data-message-author-role],[role="main"] article');const gutter=content?content.getBoundingClientRect().left-x:vw-x;
    inboxAttr(actionControl,'data-cg-dock-compact',String(!controlPosition&&vw<900&&gutter<40));
    const cw=actionControl.offsetWidth||w,ch=actionControl.offsetHeight||h;
    inboxStyleValue(actionControl,'--cg-task-available',Math.max(120,vw-clamp(x,vw-cw)-52)+'px');
    for(const [key,value] of [['left',clamp(x,vw-cw)+'px'],['top',clamp(y,vh-ch)+'px']]){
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
  window.addEventListener('resize',()=>{syncTaskExpansion();positionActionControl();renderInbox();});
  // Shared per-chat tasks, independent of response/read state. Native tab inventory
  // is per userscript install; no browser-wide URL enumeration or remote API.
  const TODO_PREFIX='cg-tab-todo-v1:', META_PREFIX='cg-tab-workspace-meta-v1:', OPEN_KEY='cg-tab-workspace-expanded-v1';
  const TASK_SIZE_KEY='cg-tab-workspace-size-v1';
  const storedTaskSize=gmRead(TASK_SIZE_KEY,null);
  let taskSize=storedTaskSize&&Number.isFinite(storedTaskSize.width)&&Number.isFinite(storedTaskSize.height)&&storedTaskSize.width>0&&storedTaskSize.height>0?storedTaskSize:null;
  let taskBox=null, taskContent=null, taskToggle=null, taskExpanded=gmRead(OPEN_KEY,null), tabInventory=null, tabObject=null, tabLoading=false, todoSignature='', lastTabSnapshot='';
  const workspaceSnapshot=()=>{const id=currentChat();return id?{id,title:readAlias()||baseTitle||'Чат',url:location.origin+location.pathname,state,instance:TAB_ID,at:Date.now()}:null;};
  function updateWorkspaceInventory(){
    const current=workspaceSnapshot();
    if(current){const k=META_PREFIX+current.id, old=gmRead(k,null);if(!old||old.title!==current.title||old.url!==current.url||old.state!==current.state)gmWrite(k,current);}
    if(typeof GM_getTab==='function'&&typeof GM_saveTab==='function'){
      const save=()=>{const snapshot=JSON.stringify(current&&{...current,at:0});if(snapshot!==lastTabSnapshot){lastTabSnapshot=snapshot;tabObject.cgWorkspace=current;try{GM_saveTab(tabObject);}catch(_){lastTabSnapshot='';}}};
      if(tabObject)save();else if(!tabLoading){tabLoading=true;try{GM_getTab(obj=>{tabLoading=false;tabObject=obj||{};save();});}catch(_){tabLoading=false;}}
    }
    if((taskBox&&!taskBox.hidden||gmRead(INBOX_ENABLED,true)!==false)&&typeof GM_getTabs==='function'){try{GM_getTabs(tabs=>{tabInventory=Object.values(tabs||{}).map(t=>t?.cgWorkspace).filter(t=>t&&typeof t.id==='string'&&typeof t.title==='string');for(const t of tabInventory){const k=META_PREFIX+t.id;if(!gmRead(k,null)&&t.url)gmWrite(k,t);}renderTasks();renderInbox();});}catch(_){tabInventory=null;}}
    renderTasks();
    renderInbox();
  }

  // Local visual inbox; native archiving is an explicit user action only.
  const BRAIN_PATH='M12 5a3 3 0 0 0-5.7-1.3A4 4 0 0 0 3.8 10a4 4 0 0 0 .4 7.3A4 4 0 0 0 12 18V5m0 0a3 3 0 0 1 5.7-1.3A4 4 0 0 1 20.2 10a4 4 0 0 1-.4 7.3A4 4 0 0 1 12 18M6.3 3.7A4 4 0 0 0 7 8m10.7-4.3A4 4 0 0 1 17 8M3.8 10A4 4 0 0 1 8 12m12.2-2A4 4 0 0 0 16 12M4.2 17.3A4 4 0 0 1 8 16m11.8 1.3A4 4 0 0 0 16 16M12 9c0 2-1 3-3 4m3-4c0 2 1 3 3 4';
  const BRAIN_SVG='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+BRAIN_PATH+'"/></svg>';
  const INBOX_PREFIX='cg-tab-inbox-processed-v1:', INBOX_ENABLED='cg-tab-inbox-enabled-v1';
  const INBOX_ROOTS='#stage-sidebar,#stage-slideover-sidebar,[data-testid="sidebar"],nav[aria-label="Chat history" i],nav[aria-label="История чатов" i]';
  let inboxError='';
  const inboxRows=new Map(), inboxBars=new Map();
  const validInboxId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(id);
  const MANUAL_STATUSES=['viewed','done','awaiting','action','idle'];
  const STATUS_CHOICES=[['auto','Автоматически'],['viewed','Прочитано'],['done','Прочитать'],['awaiting','Ждёт действия'],['action','Надо подумать'],['idle','Без отметки'],['processed','Отработано']];
  function inboxId(link){try{const u=new URL(link.getAttribute('href'),location.origin);const id=u.origin===location.origin?u.pathname.match(/\/c\/([A-Za-z0-9_-]{1,160})\/?$/)?.[1]:null;return validInboxId(id)?id:null;}catch(_){return null;}}
  function chatRecord(id){if(!validInboxId(id))return {};const v=gmRead(INBOX_PREFIX+id,null);return v&&typeof v==='object'?v:{};}
  function inboxRecord(id){const v=chatRecord(id);return v.done===true?v:null;}
  function manualStatus(id){const v=chatRecord(id);return v.done===true?'idle':MANUAL_STATUSES.includes(v.manual)?v.manual:null;}
  function remoteRunning(id){return !!id&&!!tabInventory?.some(t=>t.id===id&&t.state==='running'&&t.instance!==TAB_ID);}
  function displayStatus(){const id=currentChat();return state==='running'||remoteRunning(id)?'running':manualStatus(id)||(savedAction()?'action':state);}
  function safeChatMeta(id,meta={}){
    const title=typeof meta?.title==='string'?meta.title.trim().slice(0,200):'';
    let url='';try{const u=new URL(meta?.url||'',location.origin);if(u.origin===location.origin&&inboxId({getAttribute:()=>u.href})===id)url=u.href;}catch(_){}
    return {title,url};
  }
  function chatMeta(id,meta){
    const stored=chatRecord(id),known=gmRead(META_PREFIX+id,{}),live=tabInventory?.find(t=>t.id===id);
    const sources=[meta,stored,live,known].map(m=>safeChatMeta(id,m));
    return {title:sources.find(m=>m.title)?.title||'Чат '+id,url:sources.find(m=>m.url)?.url||location.origin+'/c/'+encodeURIComponent(id)};
  }
  function knownArchiveIds(){
    try{return typeof GM_listValues==='function'?GM_listValues().filter(k=>k.startsWith(INBOX_PREFIX)).map(k=>k.slice(INBOX_PREFIX.length)).filter(id=>validInboxId(id)&&inboxRecord(id)&&!nativeArchiveMarker(id)):[];}catch(_){return [];}
  }
  function setInboxDone(id,done,meta){
    if(!validInboxId(id)||chatBusy(id))return false;
    const old=chatRecord(id), next={...old,done:!!done,at:Date.now(),...chatMeta(id,meta)};
    if(done||old.done===true)next.manual='idle';
    const ok=gmWrite(INBOX_PREFIX+id,next);inboxError=ok?'':'Не удалось сохранить отметку. Повтори действие.';
    if(ok){render();refreshTabControls();}renderInbox();renderTasks(true);return ok;
  }
  function returnInbox(id){
    if(!validInboxId(id))return false;
    const old=chatRecord(id);if(!old.done&&!manualStatus(id))return false;
    const ok=gmWrite(INBOX_PREFIX+id,{...old,done:false,manual:null,at:Date.now()});
    if(ok){renderInbox();renderTasks();}return ok;
  }
  function chatBusy(id){
    // An unfinished rail is not proof of ongoing generation: quota/error/stop
    // can leave it incomplete indefinitely. Do not gate manual marks on it.
    if(id===currentChat()){const p=currentPair();return state==='running'||remoteRunning(id)||!!stopButton()||!!streaming(p.assistant);}
    return remoteRunning(id);
  }
  function setManualStatus(id,value){
    if(!validInboxId(id)||!STATUS_CHOICES.some(x=>x[0]===value)||chatBusy(id))return false;
    if(value==='processed')return setInboxDone(id,true);
    if(value==='auto'&&savedAction('/c/'+id)&&!storeAction(false,'/c/'+id))return false;
    const old=chatRecord(id),next={...old,done:false,manual:value==='auto'?null:value};
    if(!gmWrite(INBOX_PREFIX+id,next))return false;
    if(id===currentChat())reconcileLegacyAction();
    render();refreshTabControls();renderInbox();renderTasks(true);return true;
  }
  function reconcileLegacyAction(){
    if(state==='action'&&!savedAction()&&!manualStatus(currentChat())){
      const p=currentPair();state=p.matching&&p.ready&&waitingMarker(p.assistant?.el)?'awaiting':'viewed';
    }
  }
  function inboxAttr(el,key,value){if(el.getAttribute(key)!==value)el.setAttribute(key,value);}
  function inboxText(el,value){if(el.textContent!==value)el.textContent=value;}
  function removeInboxRow(link,entry){
    link.removeAttribute('data-cg-inbox-row');link.removeAttribute('data-cg-inbox-hidden');link.removeAttribute('data-cg-inbox-processed');
    entry.check.remove();entry.badge?.remove();inboxRows.delete(link);
  }
  let legacySidebarCleaned=false;
  function clearLegacySidebar(){
    if(legacySidebarCleaned)return;legacySidebarCleaned=true;
    for(const el of document.querySelectorAll('[data-cg-inbox-toolbar],[data-cg-inbox-archive]'))el.remove();
    for(const el of document.querySelectorAll('[data-cg-inbox-check],[data-cg-inbox-status]'))el.remove();
    for(const key of ['row','processed','hidden','wrapper-hidden','viewport','viewport-hidden','compact-row','compact-group','check-parent']){
      for(const el of document.querySelectorAll('[data-cg-inbox-'+key+']')){el.removeAttribute('data-cg-inbox-'+key);if(key==='viewport')el.style.removeProperty('--cg-inbox-active-max');}
    }
    document.getElementById('cg-tab-inbox-style')?.remove();
  }
  function clearInbox(){
    clearLegacySidebar();
    for(const [link,entry] of inboxRows)removeInboxRow(link,entry);
    for(const bar of inboxBars.values())removeNativeHeader(bar);inboxBars.clear();
    document.getElementById('cg-tab-inbox-style')?.remove();
    document.getElementById('cg-tab-native-archive-notice')?.remove();
  }
  function inboxStyle(){
    if(document.getElementById('cg-tab-inbox-style'))return;
    const style=document.createElement('style');style.id='cg-tab-inbox-style';
    style.textContent=`
      [data-cg-inbox-check]{flex:0 0 20px;width:20px;height:20px;min-width:20px;padding:2px;border:0;border-radius:4px;background:transparent;color:var(--text-secondary,GrayText);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;box-sizing:border-box}
      [data-cg-inbox-check] svg,[data-cg-inbox-status] svg,[data-cg-inbox-native-toolbar] svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round;flex:none}
      [data-cg-inbox-check][aria-checked=false] path{display:none}
      [data-cg-inbox-check]:disabled{opacity:.55;cursor:default}
      [data-cg-inbox-check]:hover:not(:disabled),[data-cg-inbox-native-toolbar] button:hover{background:color-mix(in srgb,currentColor 8%,transparent)}
      [data-cg-inbox-check]:focus-visible,[data-cg-inbox-native-toolbar] button:focus-visible{outline:2px solid currentColor;outline-offset:1px}
      [data-cg-inbox-status]{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--text-secondary,GrayText);width:16px;height:16px;margin-inline-start:4px;pointer-events:none}
      [data-cg-inbox-native-toolbar]{display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px;max-width:100%;vertical-align:middle}
      [data-cg-inbox-native-toolbar] button:disabled{opacity:.5;cursor:default}
      #cg-tab-native-archive-notice [hidden]{display:none!important}
      [data-cg-inbox-native-toolbar] button{display:inline-flex;align-items:center;gap:4px;padding:3px 6px;min-height:24px;border:1px solid var(--border-medium,#888);border-radius:6px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer}
      #cg-tab-native-archive-notice{position:fixed;bottom:16px;right:16px;z-index:2147483000;max-width:min(360px,calc(100vw - 32px));padding:10px 12px;border:1px solid var(--border-medium,#888);border-radius:8px;background:var(--main-surface-primary,Canvas);color:var(--text-primary,CanvasText);font:13px/1.4 system-ui,sans-serif;box-shadow:0 3px 16px #0003;display:flex;gap:8px;align-items:center}
      #cg-tab-native-archive-notice button{border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:4px}
    `;
    (document.head||root).append(style);
  }
  const INBOX_STATUS_PATHS={running:'M12 6v6l4 2 M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',awaiting:'M12 7v6m0 4h.01 M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',action:BRAIN_PATH,done:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M7 12l3 3 7-7',viewed:'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6m10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6',stopped:'M9 5v14m6-14v14'};
  function inboxStatus(id){
    if(id===currentChat())return displayStatus();
    if(chatBusy(id))return 'running';
    const manual=manualStatus(id);if(manual)return manual;
    if(savedAction('/c/'+id))return 'action';
    const live=tabInventory?.find(t=>t.id===id);
    const s=live?.state||gmRead(META_PREFIX+id,null)?.state;
    return s==='running'||s==='action'?'idle':s||'idle';
  }
  function statusSvg(s){const path=s==='processed'?'M5 12l4 4 10-10':INBOX_STATUS_PATHS[s]||'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20';return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';}
  function updateStatusButton(b,id){
    const s=inboxRecord(id)&&!chatBusy(id)?'processed':inboxStatus(id),label=STATUS_LABELS[s]||'Без отметки';
    if(b.getAttribute('data-state')!==s){b.innerHTML=statusSvg(s);b.setAttribute('data-state',s);b.style.color=ICON_COLORS[s]||'';}
    const text='Изменить статус: '+label;inboxAttr(b,'title',text);inboxAttr(b,'aria-label',text);inboxAttr(b,'data-cg-status-id',id||'');b.disabled=!validInboxId(id)||chatBusy(id);
  }
  let statusPicker=null;
  function openStatusPicker(id){
    if(!validInboxId(id)||chatBusy(id))return;
    statusPicker?.remove();const host=document.createElement('div');host.id='cg-tab-status-picker';statusPicker=host;
    const sh=host.attachShadow({mode:'open'});sh.innerHTML='<style>:host{position:fixed;inset:0;z-index:2147483647;font:14px/1.4 system-ui,sans-serif;color:var(--text-primary,CanvasText);color-scheme:light dark}.back{position:absolute;inset:0;background:#0005;display:grid;place-items:center}.panel{width:min(320px,calc(100vw - 32px));background:var(--main-surface-primary,Canvas);border:1px solid #8885;border-radius:12px;padding:12px;box-shadow:0 12px 35px #0003}.option{display:flex;align-items:center;gap:10px;width:100%;padding:8px;border:0;border-radius:6px;background:transparent;color:inherit;font:inherit;text-align:start;cursor:pointer}.option:hover,.option[aria-pressed=true]{background:color-mix(in srgb,currentColor 9%,transparent)}.option:focus-visible{outline:2px solid currentColor}.option svg{width:18px;height:18px;flex:none}header{font-weight:600;padding:6px 8px}.hint{font-size:12px;opacity:.7;padding:6px 8px}</style><div class="back"><section class="panel" role="dialog" aria-modal="true" aria-label="Изменить статус"><header>Статус чата</header><div class="hint">Ручная отметка действует до новой генерации.</div><div class="options"></div><div class="hint" role="status"></div></section></div>';
    const focus=document.activeElement;const close=()=>{host.remove();if(statusPicker===host)statusPicker=null;focus?.focus?.();};
    for(const [value,label] of STATUS_CHOICES){const b=document.createElement('button');b.type='button';b.className='option';b.dataset.value=value;b.setAttribute('aria-pressed',String((inboxRecord(id)?'processed':manualStatus(id)||'auto')===value));const icon=document.createElement('span');icon.style.color=ICON_COLORS[value]||'';icon.innerHTML=statusSvg(value);const txt=document.createElement('span');txt.textContent=label;b.append(icon,txt);b.onclick=()=>{if(setManualStatus(id,value))close();else sh.querySelector('[role=status]').textContent='Не удалось изменить статус. Проверь, что генерация завершена.';};sh.querySelector('.options').append(b);}
    sh.querySelector('.back').onclick=e=>{if(e.target===sh.querySelector('.back'))close();};sh.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();close();}});root.append(host);sh.querySelector('[aria-pressed=true]')?.focus();
  }
  function nativeInboxLinks(side){return [...side.querySelectorAll('a[href]')].filter(a=>!a.closest('[data-cg-inbox-archive]')).map(link=>({link,id:inboxId(link)})).filter(x=>x.id);}
  function inboxStyleValue(el,key,value){if(el.style.getPropertyValue(key)!==value)el.style.setProperty(key,value);}
  // Native archive: user-initiated only. No visit tracking, polling or observers.
  const NATIVE_ARCHIVE_LOCK='cg-chatgpt-native-archive-v1';
  const NATIVE_ARCHIVE_ICON='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 4h16v5H4zM6 9v11h12V9M10 13h4"/></svg>';
  let nativeArchiveDialog=null;
  function nativeArchiveMarker(id){return chatRecord(id).nativeArchived===true;}
  function markNativeArchived(id,value){
    const old=chatRecord(id);
    if((old.nativeArchived===true)===value)return true;
    return gmWrite(INBOX_PREFIX+id,{...old,nativeArchived:value});
  }
  function safeArchiveDiagnostic(s){return String(s||'').replace(/https?:\/\/\S+/gi,'[url]').replace(/[A-Za-z0-9_-]{20,}/g,'[id]').slice(0,200);}
  function archiveMetadata(x,fromList=false){
    if(!x||typeof x!=='object')throw Error('Неизвестный формат записи чата.');
    const id=x.id||x.conversation_id;
    if(!validInboxId(id)||(x.id&&x.conversation_id&&x.id!==x.conversation_id)||typeof x.title!=='string')throw Error('Неизвестный формат идентификатора или названия.');
    const own=k=>Object.prototype.hasOwnProperty.call(x,k);
    // is_starred=false alone is not proof of no pin; use an explicit pin field.
    const pin=!!(x.is_starred===true||x.is_pinned===true||x.pinned_time);
    const pinKnown=(own('pinned_time')&&x.pinned_time===null)||x.is_pinned===false;
    const gizmo=x.gizmo_id,type=x.gizmo_type;
    const project=!!(x.project_id||type==='project'||type==='snorlax'||String(gizmo||'').startsWith('g-p-')||String(x.conversation_template_id||'').startsWith('g-p-'));
    const projectKnown=own('gizmo_id')&&gizmo===null&&(!type||type==='gpt')||typeof gizmo==='string'&&/^g-(?!p-)[A-Za-z0-9_-]+$/.test(gizmo)&&type==='gpt';
    const archived=x.is_archived===true?true:x.is_archived===false||fromList&&x.is_archived===undefined?false:null;
    const hard=archived===true?'Уже в архиве':pin?'Закреплён':project?'В проекте':x.is_temporary_chat===true?'Временный чат':x.is_read_only===true?'Только для чтения':'';
    const unknown=!pinKnown?'Закреплённость неизвестна':!projectKnown?'Принадлежность к проекту неизвестна':archived!==false?'Статус архива неизвестен':'';
    return {id,title:x.title||'Без названия',archived,reason:hard||unknown,protectionUnknown:!hard&&!!unknown};
  }
  async function archiveCollect(fetchPage,stopped=()=>false,progress=()=>{}){
    const found=new Map(),issues=new Set(),fieldCounts={pinned_time:0,is_pinned:0,is_starred:0,gizmo_id:0,gizmo_type:0,project_id:0,is_archived:0};let total=null,offset=0,complete=false,pages=0,duplicates=0,invalid=0,missing=false,end='limit';
    for(let page=0;page<500;page++){
      if(stopped()){issues.add('Сбор остановлен');end='stopped';break;}
      let data;try{data=await fetchPage(offset);}catch(e){issues.add(safeArchiveDiagnostic(e?.message||e));end='error';break;}pages++;
      if(!data||!Array.isArray(data.items)){issues.add('Неизвестный формат списка');end='schema';break;}
      if(Number.isInteger(data.offset)&&data.offset!==offset){issues.add('Сервер вернул другую страницу');end='offset';break;}
      if(data.has_missing_conversations===true){missing=true;issues.add('Сервер сообщает о пропущенных чатах');}
      if(Number.isInteger(data.total)&&data.total>=0){if(total!==null&&total!==data.total)issues.add('Количество изменилось при подгрузке');total=data.total;}
      else if(total!==null)issues.add('Сервер перестал возвращать общее количество');
      const before=found.size;
      for(const x of data.items){
        try{for(const k of Object.keys(fieldCounts))if(x&&Object.prototype.hasOwnProperty.call(x,k))fieldCounts[k]++;const r=archiveMetadata(x,true),old=found.get(r.id);
          if(old){duplicates++;issues.add('Повторяющиеся ID');if(old.reason!==r.reason||old.archived!==r.archived)found.set(r.id,{...old,reason:'Противоречивые признаки защиты',protectionUnknown:false});}
          else found.set(r.id,r);
        }catch(e){invalid++;issues.add(safeArchiveDiagnostic(e?.message||e));}
      }
      offset+=data.items.length;progress(found.size,total);
      if(stopped()){issues.add('Сбор остановлен');end='stopped';break;}
      if(!data.items.length){end='empty';break;}
      if(found.size===before){issues.add('Подгрузка не продвигается');end='stalled';break;}
      if(total!==null&&offset>=total){end='total';break;}
    }
    if(end==='limit')issues.add('Достигнут предел страниц');
    if(total===null)issues.add('Сервер не сообщил общее количество');
    if(total!==null&&found.size!==total)issues.add('Полученное количество не совпадает с общим');
    complete=(end==='empty'||end==='total')&&!issues.size&&total!==null&&found.size===total&&offset===total;
    return {rows:[...found.values()],total,complete,issue:complete?'':[...issues].join('; ')||'Полнота списка не подтверждена',diagnostic:{pages,received:offset,unique:found.size,duplicates,invalid,missing,total,end,fieldCounts}};
  }
  async function archiveRunCore(ids,api,isBusy,persist,stopped=()=>false,onResult=()=>{},onStep=()=>{}){
    const results=[];
    const record=r=>{results.push(r);onResult(r,results.length);};
    for(const id of [...new Set(ids)]){
      if(stopped())break;let phase='check';
      try{
        onStep(id,phase);const r=await api.detail(id);
        if(r.id!==id)throw Error('ID ответа не совпал');
        if(r.archived===true){record({id,status:'already',local:persist(id)});continue;}
        if(r.reason||r.protectionUnknown||r.archived!==false){record({id,status:'skip',reason:r.reason||'Защита не подтверждена'});continue;}
        if(stopped())break;
        if(await isBusy(id)){record({id,status:'skip',reason:'Чат выполняется или его состояние неизвестно'});continue;}
        if(stopped())break;
        phase='write';onStep(id,phase);await api.archive(id);
        phase='verify';onStep(id,phase);const verified=await api.detail(id);
        if(verified.id!==id||verified.archived!==true)throw Error('Сервер не подтвердил архивацию');
        record({id,status:'ok',local:persist(id)});
      }catch(e){
        if(phase==='check'&&e?.http===404){record({id,status:'skip',reason:'Чат недоступен в текущем пространстве'});continue;}
        record({id,status:phase==='check'?'error':'unconfirmed',reason:safeArchiveDiagnostic(e?.message||e)});break;
      }
    }
    return results;
  }
  function archiveWorkspace(){
    try{const raw=document.cookie.split(';').map(x=>x.trim()).find(x=>x.startsWith('_account='));if(!raw)return '';const id=decodeURIComponent(raw.slice(9));return /^[A-Za-z0-9_-]{1,160}$/.test(id)?id:'';}catch(_){return '';}
  }
  async function archiveApi(){
    if(!['https://chatgpt.com','https://chat.openai.com'].includes(location.origin))throw Error('Архивация доступна только на сайте ChatGPT');
    const workspace=archiveWorkspace();
    async function request(path,options={}){
      const response=await fetch(path,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000),...options});
      if(!response.ok){const e=Error(response.status===429?'Лимит запросов ChatGPT; операция остановлена':'HTTP '+response.status);e.http=response.status;throw e;}
      if(options.method==='PATCH')return null;
      return response.json();
    }
    const session=await request('/api/auth/session');
    if(typeof session?.accessToken!=='string'||!session.accessToken)throw Error('Не удалось получить текущую сессию ChatGPT');
    const headers={Authorization:'Bearer '+session.accessToken};
    if(workspace)headers['ChatGPT-Account-Id']=workspace;
    let last=0;
    async function call(path,method='GET',body){
      if(archiveWorkspace()!==workspace)throw Error('Рабочее пространство изменилось; открой список заново');
      const wait=1200-(Date.now()-last);if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
      if(archiveWorkspace()!==workspace)throw Error('Рабочее пространство изменилось');
      last=Date.now();
      return request(path,{method,headers:body?{...headers,'Content-Type':'application/json'}:headers,body:body?JSON.stringify(body):undefined});
    }
    return {
      page:offset=>call('/backend-api/conversations?offset='+offset+'&limit=100&order=updated&is_archived=false'),
      async detail(id){
        const encoded=encodeURIComponent(id);let x;
        try{x=await call('/backend-api/conversations/'+encoded);}catch(e){if(![404,405].includes(e.http))throw e;x=await call('/backend-api/conversation/'+encoded);}
        const r=archiveMetadata(x);if(r.id!==id)throw Error('ID ответа не совпал');return r;
      },
      archive:id=>call('/backend-api/conversation/'+encodeURIComponent(id),'PATCH',{is_archived:true})
    };
  }
  async function archiveBusy(id){
    if(chatBusy(id))return true;
    if(typeof GM_getTabs!=='function')return true;
    return new Promise(resolve=>{
      let finished=false;const finish=v=>{if(finished)return;finished=true;clearTimeout(timer);resolve(v);};
      const timer=setTimeout(()=>finish(true),2000);
      try{GM_getTabs(tabs=>finish(!tabs||Object.values(tabs).some(t=>t?.cgWorkspace?.id===id&&t.cgWorkspace.state==='running')||chatBusy(id)));}catch(_){finish(true);}
    });
  }
  async function archiveExclusive(work){
    if(!navigator.locks?.request)throw Error('Межвкладочная блокировка недоступна; архивация отключена');
    return navigator.locks.request(NATIVE_ARCHIVE_LOCK,{ifAvailable:true},async lock=>{
      if(!lock)throw Error('Архивация уже запущена в другой вкладке');
      return work();
    });
  }
  function archiveSmallButton(title,click){
    const b=document.createElement('button');b.type='button';b.title=title;b.setAttribute('aria-label',title);b.innerHTML=NATIVE_ARCHIVE_ICON;b.onclick=click;return b;
  }
  function openNativeArchive(singleId=null,initialScope='done'){
    if(nativeArchiveDialog?.isConnected){if(!nativeArchiveDialog.open)nativeArchiveDialog.showModal();nativeArchiveDialog.focus();return;}
    if(singleId!==null&&!validInboxId(singleId))return;
    const host=document.createElement('div');host.dataset.cgNativeArchive='';host.style.cssText='all:initial!important;display:block!important;';
    const shadow=host.attachShadow({mode:'open'}),d=document.createElement('dialog');nativeArchiveDialog=d;
    const dark=document.documentElement.classList.contains('dark')||document.documentElement.dataset.theme==='dark'||(!document.documentElement.classList.contains('light')&&matchMedia('(prefers-color-scheme: dark)').matches);
    d.className=dark?'dark':'';d.setAttribute('aria-label',singleId?'Архивировать чат':'Архивация чатов');d.tabIndex=-1;
    const style=document.createElement('style');style.textContent=`
      *{box-sizing:border-box} [hidden]{display:none!important}
      dialog{--bg:#fff;--fg:#202123;--muted:#626971;--line:#c8cbd0;--soft:#f4f5f6;--sel:#e5efff;--blue:#245ca8;--warn:#795300;color-scheme:light;position:fixed;inset:0;margin:auto;padding:0;width:min(760px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);border:1px solid var(--line);border-radius:14px;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,sans-serif;overflow:auto;box-shadow:0 12px 42px #0005}
      dialog.dark{--bg:#212327;--fg:#f0f1f3;--muted:#b3b8c2;--line:#646a75;--soft:#30333a;--sel:#203f62;--blue:#91baff;--warn:#ffdc91;color-scheme:dark}
      dialog::backdrop{background:#0007} header,footer{padding:14px 18px;display:flex;align-items:center;gap:8px;flex-wrap:wrap} header{border-bottom:1px solid var(--line);justify-content:space-between} header strong{font-size:18px} main{padding:12px 18px;display:grid;gap:10px} footer{border-top:1px solid var(--line)}
      button,input{font:inherit;color:inherit} button{min-height:34px;padding:5px 10px;border:1px solid var(--line);border-radius:7px;background:var(--bg);cursor:pointer} button:hover:not(:disabled){background:var(--soft)} button:disabled{opacity:.5;cursor:not-allowed} button:focus-visible,input:focus-visible{outline:2px solid var(--blue);outline-offset:2px} button.primary{background:#245ca8;color:#fff;border-color:#245ca8;font-weight:600} button.primary:hover:not(:disabled){background:#194b92} button.scope[aria-pressed=true]{border:2px solid var(--blue);background:var(--sel);font-weight:600;padding:4px 9px}
      .controls,.pages,.selection{display:flex;align-items:center;flex-wrap:wrap;gap:8px} .search{flex:1;min-width:170px;height:36px;border:1px solid var(--line);border-radius:7px;background:var(--bg);padding:6px 10px} .muted{color:var(--muted);font-size:13px} .notice{padding:9px 10px;background:var(--soft);border:1px solid var(--line);border-radius:7px;overflow-wrap:anywhere} .notice[data-tone=warn]{color:var(--warn)}
      .list{max-height:min(45vh,420px);overflow:auto;border:1px solid var(--line);border-radius:8px} .row{display:flex;align-items:center;gap:10px;min-height:44px;padding:8px 10px;border-bottom:1px solid var(--line);cursor:pointer;overflow-wrap:anywhere} .row:last-child{border-bottom:0} .row[data-selected=true]{background:var(--sel);box-shadow:inset 3px 0 var(--blue)} .row[data-blocked=true]{cursor:default;color:var(--muted)} .row input[type=checkbox]{appearance:auto!important;-webkit-appearance:checkbox!important;display:block!important;visibility:visible!important;opacity:1!important;position:static!important;width:19px!important;height:19px!important;min-width:19px;flex:none;margin:0;accent-color:#245ca8;cursor:pointer} .row input:disabled{cursor:default} .name{flex:1;min-width:0} .tag{font-size:12px;color:var(--muted);max-width:42%;text-align:right} .empty{padding:12px;color:var(--muted)}
      .stats{font-weight:600} progress{width:100%;height:13px;accent-color:#245ca8} .progress{display:grid;gap:6px} .spacer{flex:1} .confirm{padding:10px;border:1px solid var(--blue);border-radius:8px;background:var(--sel);display:flex;gap:8px;align-items:center;flex-wrap:wrap} .confirm span{flex-basis:100%} .results{max-height:160px;overflow:auto;margin:0;padding:0 0 0 20px;font-size:13px} .results li{margin:4px 0;overflow-wrap:anywhere} .close{min-width:80px}
      @media(max-width:500px){header,footer,main{padding:10px} .tag{max-width:36%} .row{gap:6px}}
    `;
    const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;};
    const button=(txt,fn,cls)=>{const b=el('button',txt,cls);b.type='button';b.onclick=fn;return b;};
    const header=el('header'),main=el('main'),footer=el('footer'),title=el('strong',singleId?'Архивировать чат':'Архивация чатов');
    const close=button('Закрыть',()=>dismiss(),'close');header.append(title,close);
    const help=el('div','Закреплённые, проектные и выполняющиеся чаты не архивируются. Перед каждым переносом проверяются актуальные признаки защиты. Чаты не удаляются.','muted');
    const info=el('div','','notice');info.setAttribute('role','status');info.setAttribute('aria-live','polite');
    const scopes=el('div',undefined,'controls'),scopeButtons=new Map();let scope=singleId?'single':['all','active'].includes(initialScope)?initialScope:'done';
    for(const [id,label] of [['done','Отработано'],['all','Все чаты'],['active','Активные']]){const b=button(label,()=>changeScope(id),'scope');scopeButtons.set(id,b);scopes.append(b);}
    const search=el('input',undefined,'search');search.type='search';search.placeholder='Поиск по названию';search.setAttribute('aria-label','Поиск по названию');scopes.append(search);
    const selection=el('div',undefined,'selection'),all=button('Выбрать все',()=>{if(busy)return;for(const r of filtered())if(!blocked(r))chosen.add(r.id);confirming=false;render();}),clear=button('Снять выбор',()=>{chosen.clear();confirming=false;render();});selection.append(all,clear);
    const list=el('div',undefined,'list'),pages=el('div',undefined,'pages'),prev=button('Назад',()=>{page=Math.max(0,page-1);render();}),next=button('Далее',()=>{page++;render();}),pageLabel=el('span',undefined,'muted');pages.append(prev,pageLabel,next);
    const progressBox=el('div',undefined,'progress'),progressText=el('strong'),progress=el('progress');progressBox.append(progressText,progress);progressBox.hidden=true;
    const resultTitle=el('div','Результаты операции','stats'),resultList=el('ul',undefined,'results');resultTitle.hidden=resultList.hidden=true;
    const confirmation=el('div',undefined,'confirm'),confirmText=el('span'),confirmYes=button('Подтвердить архивацию',()=>execute(),'primary'),confirmNo=button('Отмена',()=>{confirming=false;render();});confirmation.append(confirmText,confirmYes,confirmNo);confirmation.hidden=true;
    const count=el('span',undefined,'stats'),run=button('Архивировать выбранные',()=>{if(!busy&&chosen.size){confirming=true;render();confirmYes.focus();}},'primary');
    const reload=button('Обновить список',()=>{if(scope==='done'||scope==='single'){chosen.clear();confirming=false;outcomes.clear();seed();render();}else loadRemote();});
    const halt=button('Остановить',()=>requestStop());halt.hidden=true;
    const diag=button('Диагностика',()=>copyDiagnostic());
    const refreshSite=button('Обновить страницу',()=>{if(confirm('Обновить страницу? Несохранённый черновик может потеряться.'))location.reload();});refreshSite.hidden=true;
    footer.append(count,el('span',undefined,'spacer'),diag,reload,refreshSite,halt,run);
    main.append(help,scopes,info,selection,list,pages,progressBox,resultTitle,resultList,confirmation);d.append(header,main,footer);shadow.append(style,d);document.body.append(host);
    if(singleId){scopes.hidden=selection.hidden=pages.hidden=true;run.textContent='Архивировать чат';reload.hidden=true;}
    const chosen=new Set(),outcomes=new Map();let local=[],remote=null,page=0,busy='',stop=false,confirming=false,runTotal=0,runDone=0,lastSummary='',lastDiag=null;
    function seed(){const ids=singleId?[singleId]:knownArchiveIds();local=[...new Set(ids)].map(id=>({id,title:chatMeta(id).title,reason:'',pending:true}));if(singleId&&!blocked(local[0]))chosen.add(singleId);}
    function source(){return scope==='done'||scope==='single'?local:remote?.rows||[];}
    function blocked(r){if(!r)return 'Чат не найден';const o=outcomes.get(r.id);if(o)return o.reason||'Уже обработан';if(chatBusy(r.id))return 'Выполняется';return r.protectionUnknown?'':r.reason||'';}
    function filtered(){const q=search.value.trim().toLocaleLowerCase();return source().filter(r=>(scope!=='active'||!inboxRecord(r.id))&&(!q||r.title.toLocaleLowerCase().includes(q)));}
    function prune(){const allowed=new Set(filtered().filter(r=>!blocked(r)).map(r=>r.id));for(const id of chosen)if(!allowed.has(id))chosen.delete(id);confirming=false;}
    function changeScope(id){if(busy||id===scope)return;scope=id;page=0;chosen.clear();confirming=false;search.value='';lastSummary='';if((id==='all'||id==='active')&&!remote){render();loadRemote();}else render();}
    search.oninput=()=>{page=0;prune();render();};
    function setRow(row,check,r){check.checked=chosen.has(r.id);check.disabled=!!busy||!!blocked(r);row.dataset.selected=String(check.checked);row.dataset.blocked=String(!!blocked(r));}
    function sync(visible,eligible){
      count.textContent='Выбрано: '+chosen.size;
      for(const [id,b] of scopeButtons){b.setAttribute('aria-pressed',String(id===scope));b.disabled=!!busy;}
      search.disabled=!!busy;all.disabled=!!busy||!eligible.length||eligible.every(r=>chosen.has(r.id));clear.disabled=!!busy||!chosen.size;
      all.textContent=(scope==='all'||scope==='active')&&!remote?.complete?'Выбрать загруженные ('+eligible.length+')':'Выбрать все ('+eligible.length+')';
      run.disabled=!!busy||!chosen.size||confirming;run.textContent=busy==='archive'?'Архивация…':singleId?'Архивировать чат':'Архивировать выбранные ('+chosen.size+')';
      reload.disabled=!!busy;refreshSite.disabled=!!busy;halt.hidden=!busy;halt.disabled=stop;close.textContent=busy?'Закрыть и остановить':'Закрыть';
      prev.disabled=!!busy||page===0;next.disabled=!!busy||(page+1)*80>=visible.length;
      pageLabel.textContent='Страница '+(page+1)+' из '+Math.max(1,Math.ceil(visible.length/80));
      confirmation.hidden=!confirming;confirmText.textContent='Перенести '+chosen.size+' выбранных чат(ов) в штатный архив ChatGPT? Защищённые будут пропущены.';confirmYes.disabled=!!busy||!chosen.size;
      progressBox.hidden=!busy;resultTitle.hidden=resultList.hidden=!resultList.childElementCount;
      if(busy){progressText.textContent=stop?'Остановка после текущего чата…':busy==='load'?'Загрузка списка…':'Обработано '+runDone+' из '+runTotal;if(busy==='archive'){progress.max=Math.max(1,runTotal);progress.value=runDone;}else progress.removeAttribute('value');}
    }
    function render(){
      const visible=filtered(),eligible=visible.filter(r=>!blocked(r));page=Math.min(page,Math.max(0,Math.ceil(visible.length/80)-1));
      const nodes=visible.slice(page*80,page*80+80).map(r=>{const row=el('label',undefined,'row'),check=el('input');check.type='checkbox';check.setAttribute('aria-label','Выбрать: '+r.title);const name=el('span',r.title,'name');if(inboxRecord(r.id))name.style.textDecoration='line-through';const reason=blocked(r),tag=el('span',reason||(r.pending||r.protectionUnknown?'Проверим перед архивом':inboxRecord(r.id)?'Отработано':'Активный'),'tag');row.append(check,name,tag);setRow(row,check,r);check.onchange=()=>{if(busy||blocked(r)){setRow(row,check,r);return;}if(check.checked)chosen.add(r.id);else chosen.delete(r.id);confirming=false;setRow(row,check,r);sync(visible,eligible);};return row;});
      list.replaceChildren(...(nodes.length?nodes:[el('div',busy?'Загрузка…':'Нет чатов по фильтру','empty')]));
      if(!busy){const partial=(scope==='all'||scope==='active')&&remote&&!remote.complete;info.dataset.tone=partial?'warn':'';info.textContent=lastSummary||(scope==='done'?'Отработано: '+local.length+' (локальный список).':scope==='single'?'Проверь выбранный чат.':remote?'Подгружено '+remote.rows.length+(remote.total===null?'':' из '+remote.total)+(partial?'. Полнота не подтверждена: '+remote.issue+'. Выбрать можно только полученные записи.':'. Список сверён.'):'Список ещё не загружен.')+' По фильтру: '+visible.length+'; доступно для выбора: '+eligible.length+'.';}
      sync(visible,eligible);
    }
    function requestStop(){if(busy){stop=true;confirming=false;info.textContent='Остановка: текущий чат может завершить архивацию и проверку; новые чаты не начнутся.';render();}}
    function dispose(){if(nativeArchiveDialog===d)nativeArchiveDialog=null;host.remove();}
    function dismiss(){if(busy)requestStop();d.close();if(!busy)dispose();}
    d.addEventListener('cancel',e=>{e.preventDefault();dismiss();});d.addEventListener('close',()=>{if(!busy&&!d.open)dispose();});
    function finish(){busy='';confirming=false;render();if(!d.open)dispose();}
    async function loadRemote(){
      if(busy)return;busy='load';stop=false;chosen.clear();confirming=false;page=0;lastSummary='';remote=null;render();info.textContent='Получаем список чатов по страницам…';
      try{await archiveExclusive(async()=>{const api=await archiveApi();remote=await archiveCollect(api.page,()=>stop,(n,total)=>{info.textContent='Подгружено '+n+(total===null?'':' из '+total)+'…';});for(const r of remote.rows)if(r.archived===false&&nativeArchiveMarker(r.id))markNativeArchived(r.id,false);});lastDiag=remote?.diagnostic||null;seed();}
      catch(e){lastSummary='Не удалось загрузить список: '+String(e?.message||e);}
      finally{finish();}
    }
    async function execute(){
      if(busy||!confirming||!chosen.size)return;const candidates=filtered().filter(r=>chosen.has(r.id)&&!blocked(r)),ids=candidates.map(r=>r.id);if(!ids.length){confirming=false;render();return;}
      const names=new Map(candidates.map(r=>[r.id,r.title]));busy='archive';stop=false;confirming=false;runTotal=ids.length;runDone=0;lastSummary='';resultList.replaceChildren();render();info.textContent='Начинаем проверку выбранных чатов…';let results=[];
      const label={ok:'Архивирован',already:'Уже в архиве',skip:'Пропущен',error:'Ошибка',unconfirmed:'Не подтверждено'};
      try{await archiveExclusive(async()=>{const api=await archiveApi();results=await archiveRunCore(ids,api,archiveBusy,id=>markNativeArchived(id,true),()=>stop,(r,n)=>{runDone=n;const text=label[r.status]+(r.reason?': '+r.reason:'');resultList.append(el('li',names.get(r.id)+' — '+text));resultTitle.hidden=resultList.hidden=false;outcomes.set(r.id,{...r,reason:text});chosen.delete(r.id);progress.value=n;progressText.textContent='Обработано '+n+' из '+runTotal;count.textContent='Осталось в выборе: '+chosen.size;},(id,phase)=>{if(!stop)info.textContent=({check:'Проверяем',write:'Архивируем',verify:'Подтверждаем'}[phase]||phase)+': '+names.get(id);});});
        const done=new Set(results.filter(r=>r.status==='ok'||r.status==='already').map(r=>r.id));local=local.filter(r=>!done.has(r.id));if(remote)remote.rows=remote.rows.filter(r=>!done.has(r.id));
        const summary='Архивировано: '+results.filter(r=>r.status==='ok').length+' · уже в архиве: '+results.filter(r=>r.status==='already').length+' · пропущено: '+results.filter(r=>r.status==='skip').length+' · ошибки: '+results.filter(r=>r.status==='error'||r.status==='unconfirmed').length+' · не обработано: '+(ids.length-results.length);
        const failed=results.some(r=>r.status==='error'||r.status==='unconfirmed');lastSummary=(stop?'Остановлено. ':failed?'Остановлено из-за ошибки. ':'Операция завершена. ')+summary+(results.some(r=>(r.status==='ok'||r.status==='already')&&!r.local)?' · Не удалось обновить локальный инбокс для части чатов.':'');lastDiag={...lastDiag,operation:{selected:ids.length,processed:results.length,counts:Object.fromEntries(Object.keys(label).map(k=>[k,results.filter(r=>r.status===k).length])),reasons:[...new Set(results.filter(r=>r.reason).map(r=>safeArchiveDiagnostic(r.reason)))]}};
        if(done.size){refreshSite.hidden=false;renderInbox();renderTasks(true);}
      }catch(e){lastSummary='Архивация остановлена: '+String(e?.message||e);}
      finally{inboxError=lastSummary;renderInbox();finish();}
    }
    function copyDiagnostic(){const v=JSON.stringify({version:VERSION,scope,local:local.length,remote:remote?{count:remote.rows.length,total:remote.total,complete:remote.complete,issue:safeArchiveDiagnostic(remote.issue)}:null,selected:chosen.size,busy,details:lastDiag},null,2);try{GM_setClipboard(v,'text');info.textContent='Диагностика скопирована (без названий, ID и содержимого чатов).';}catch(_){info.textContent='Не удалось скопировать диагностику.';}}
    try{seed();render();d.showModal();if(scope==='all'||scope==='active')loadRemote();}catch(e){dispose();inboxError='Не удалось открыть окно архивации: '+String(e?.message||e);renderInbox();}
  }

  // Native sidebar owns row visibility, grouping, scrolling and pagination.
  let quickArchivePending=null,quickArchiveWorkspace=null;
  const quickArchiveVerified=new Set(),quickArchiveSelected=new Set();
  function syncQuickArchiveWorkspace(){
    const scope=archiveWorkspace();
    if(quickArchiveWorkspace!==scope){quickArchiveWorkspace=scope;quickArchiveSelected.clear();quickArchiveVerified.clear();}
    return scope;
  }
  function toggleQuickArchive(id){
    syncQuickArchiveWorkspace();
    if(!validInboxId(id)||quickArchivePending!==null||quickArchiveVerified.has(id))return false;
    if(quickArchiveSelected.has(id))quickArchiveSelected.delete(id);
    else{if(chatBusy(id))return false;quickArchiveSelected.add(id);}
    renderInbox();return true;
  }
  function showArchiveNotice(message,refresh=false){
    let box=document.getElementById('cg-tab-native-archive-notice');
    if(!box){
      box=document.createElement('div');box.id='cg-tab-native-archive-notice';box.setAttribute('role','status');box.setAttribute('aria-live','polite');
      const label=document.createElement('span'),update=document.createElement('button'),close=document.createElement('button');
      update.type='button';update.textContent='Обновить страницу';update.title='Обновить список; несохранённый черновик может потеряться';update.onclick=e=>{if(e.isTrusted&&confirm('Обновить страницу? Несохранённый черновик может потеряться.'))location.reload();};
      close.type='button';close.textContent='×';close.setAttribute('aria-label','Закрыть уведомление');close.onclick=()=>box.remove();box.append(label,update,close);(document.body||root).append(box);
    }
    inboxText(box.firstElementChild,message);box.children[1].hidden=!refresh;
  }
  async function quickArchiveSelectedChats(){
    const scope=syncQuickArchiveWorkspace();
    if(quickArchivePending!==null||!quickArchiveSelected.size)return false;
    const ids=[...quickArchiveSelected].filter(id=>validInboxId(id)&&!quickArchiveVerified.has(id));
    if(!ids.length)return false;
    quickArchivePending=ids;renderInbox();showArchiveNotice('Архивируем выбранные: 0/'+ids.length+'…');
    try{
      const results=await archiveExclusive(async()=>{
        if(archiveWorkspace()!==scope)throw Error('Рабочее пространство изменилось');
        const api=await archiveApi();
        return archiveRunCore(ids,api,archiveBusy,x=>markNativeArchived(x,true),
          ()=>archiveWorkspace()!==scope,(_,n)=>showArchiveNotice('Архивируем выбранные: '+n+'/'+ids.length+'…'));
      });
      const done=results.filter(r=>r.status==='ok'||r.status==='already');
      if(syncQuickArchiveWorkspace()===scope)for(const r of done){quickArchiveSelected.delete(r.id);quickArchiveVerified.add(r.id);}
      const issues=results.filter(r=>r.status!=='ok'&&r.status!=='already');
      const reasons=[...new Set(issues.map(r=>safeArchiveDiagnostic(r.reason||r.status)))];
      const message='Архивировано: '+results.filter(r=>r.status==='ok').length+'; уже в архиве: '+results.filter(r=>r.status==='already').length+'; не завершено: '+(ids.length-done.length)+'.'+(reasons.length?' '+reasons.join('; ').slice(0,240)+'.':'')+(done.some(r=>r.local===false)?' Часть локальных отметок не сохранена.':'')+(done.length?' Если строки остались, обнови страницу один раз.':'');
      showArchiveNotice(message,done.length>0);if(done.length)renderTasks(true);
      return done.length===ids.length;
    }catch(e){showArchiveNotice('Архивация не подтверждена: '+safeArchiveDiagnostic(e?.message||e));return false;}
    finally{quickArchivePending=null;renderInbox();}
  }
  function updateNativeArchiveToolbar(bar){
    const count=quickArchiveSelected.size,pending=quickArchivePending!==null;
    inboxText(bar.quick,pending?'Архивация…':'В архив ('+count+')');
    if(bar.quick.disabled!==(pending||!count))bar.quick.disabled=pending||!count;
    if(bar.bulk.disabled!==pending)bar.bulk.disabled=pending;
  }
  function removeNativeHeader(bar){
    if(bar.node?.nodeValue===bar.replacement)bar.node.nodeValue=bar.original;
    bar.toolbar?.remove();
  }
  function nativeRecentHeader(side){
    const walker=document.createTreeWalker(side,NodeFilter.SHOW_TEXT),matches=[];
    let n;
    while((n=walker.nextNode())){
      const value=n.nodeValue.trim(),parent=n.parentElement;
      if(!/^(?:Недавние|Recent|Recents|Recent chats)$/i.test(value)||!parent||parent.closest('a,[data-cg-inbox-native-toolbar],[data-cg-inbox-check],[data-cg-inbox-status],[role="group"].sidebar-item'))continue;
      const heading=parent.closest('h1,h2,h3,h4,[role="heading"]');
      const control=parent.closest('button,[role="button"]');
      const anchor=control||heading||parent;
      if(anchor===side||!side.contains(anchor)||anchor.closest('a')||nativeInboxLinks(anchor).length)continue;
      matches.push({node:n,anchor,semantic:!!(heading||control)});
    }
    const semantic=matches.filter(x=>x.semantic),eligible=semantic.length?semantic:matches;
    return eligible.length===1?eligible[0]:null;
  }
  function decorateNativeHeader(side){
    const prior=inboxBars.get(side);
    if(prior&&prior.node.isConnected&&side.contains(prior.node)&&prior.node.nodeValue===prior.replacement&&prior.toolbar.isConnected){updateNativeArchiveToolbar(prior);return;}
    if(prior){removeNativeHeader(prior);inboxBars.delete(side);}
    const candidate=nativeRecentHeader(side);if(!candidate)return;
    const {node,anchor}=candidate,original=node.nodeValue,replacement=original.replace(original.trim(),'Что делаем');
    const toolbar=document.createElement('span');toolbar.setAttribute('data-cg-inbox-native-toolbar','');
    const button=archiveSmallButton('Массовая архивация',()=>openNativeArchive(null,'done'));button.append(document.createTextNode('Архив'));const quick=document.createElement('button');quick.type='button';quick.title='Архивировать отмеченные чаты без дополнительного диалога';quick.onclick=e=>{if(e.isTrusted)void quickArchiveSelectedChats();};toolbar.append(button,quick);
    node.nodeValue=replacement;anchor.after(toolbar);
    const bar={node,original,replacement,toolbar,bulk:button,quick};inboxBars.set(side,bar);updateNativeArchiveToolbar(bar);
  }
  function inboxLayoutReport(){
    return {mode:'native-sidebar',headers:inboxBars.size,rows:inboxRows.size,legacyMarks:knownArchiveIds().length,pending:quickArchivePending!==null,verified:quickArchiveVerified.size,selected:quickArchiveSelected.size};
  }
  function renderInbox(){try{if(inboxError.startsWith('Инбокс: '))inboxError='';renderInboxImpl();}catch(e){inboxError='Инбокс: '+String(e?.message||e);try{clearInbox();}catch(_){} }}
  function renderInboxImpl(){
    clearLegacySidebar();
    syncQuickArchiveWorkspace();
    if(gmRead(INBOX_ENABLED,true)===false){quickArchiveSelected.clear();clearInbox();return;}
    const allSides=[...document.querySelectorAll(INBOX_ROOTS)];
    const roots=allSides.filter(side=>!allSides.some(other=>other!==side&&side.contains(other)));
    // Select outermost matching root to retain the native headings.
    const outer=allSides.filter(side=>!allSides.some(other=>other!==side&&other.contains(side)));
    const sides=outer.length?outer:roots,found=new Set(),ids=new Set();
    for(const [side,bar] of inboxBars)if(!sides.includes(side)){removeNativeHeader(bar);inboxBars.delete(side);}
    if(sides.length)inboxStyle();
    for(const side of sides){
      decorateNativeHeader(side);
      for(const {link,id} of nativeInboxLinks(side)){
        found.add(link);ids.add(id);let entry=inboxRows.get(link);
        if(!entry){
          const check=document.createElement('button');check.type='button';check.setAttribute('data-cg-inbox-check','');check.setAttribute('role','checkbox');
          check.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="m7 12 3 3 7-7"/></svg>';
          check.onclick=e=>{e.preventDefault();e.stopPropagation();if(!e.isTrusted)return;const cid=inboxId(link);if(cid&&link.isConnected)toggleQuickArchive(cid);};
          entry={check,badge:null};inboxRows.set(link,entry);
        }
        inboxAttr(link,'data-cg-inbox-row','');
        // Do not force geometry on native rows: add only to an existing horizontal flex container.
        const parent=link.parentElement,cs=parent?getComputedStyle(parent):null;
        const inline=!!cs&&/^(?:inline-)?flex$/.test(cs.display)&&/^row/.test(cs.flexDirection);
        if(inline){if(entry.check.nextElementSibling!==link)link.before(entry.check);}
        else if(entry.check.isConnected)entry.check.remove();
        const archived=quickArchiveVerified.has(id),pending=quickArchivePending?.includes(id),selected=quickArchiveSelected.has(id);
        const label=archived?'Архивирован — обнови список':pending?'Архивация…':selected?'Снять выбор для архивации':'Выбрать для архивации';
        inboxAttr(entry.check,'aria-checked',String(archived||selected));inboxAttr(entry.check,'aria-label',label+': '+link.textContent.trim().slice(0,180));inboxAttr(entry.check,'title',label);
        const disabled=archived||quickArchivePending!==null||(!selected&&chatBusy(id));if(entry.check.disabled!==disabled)entry.check.disabled=disabled;
        const st=inboxStatus(id);if(INBOX_STATUS_PATHS[st]){if(!entry.badge){entry.badge=document.createElement('span');entry.badge.setAttribute('data-cg-inbox-status','');entry.badge.setAttribute('role','img');}if(entry.badge.parentElement!==link)link.append(entry.badge);if(entry.badge.getAttribute('data-state')!==st){entry.badge.innerHTML=statusSvg(st);entry.badge.setAttribute('data-state',st);entry.badge.style.color=ICON_COLORS[st]||'';}inboxAttr(entry.badge,'aria-label',STATUS_LABELS[st]);inboxAttr(entry.badge,'title',STATUS_LABELS[st]);}else if(entry.badge){entry.badge.remove();entry.badge=null;}
      }
    }
    for(const [link,entry] of inboxRows)if(!found.has(link))removeInboxRow(link,entry);
    for(const id of quickArchiveVerified)if(!ids.has(id))quickArchiveVerified.delete(id);
  }

  function applyTaskSize(){
    if(!taskBox)return;
    if(taskSize){taskBox.style.width=taskSize.width+'px';taskBox.style.height=taskSize.height+'px';}
    else{taskBox.style.removeProperty('width');taskBox.style.removeProperty('height');}
    const bar=actionControl?.shadowRoot?.querySelector('.workspace-bar');
    const maxHeight=Math.max(40,innerHeight-(actionControl?.getBoundingClientRect().top||54)-16);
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
    for(const id of knownArchiveIds())if(!rows.has(id))rows.set(id,{id,...chatMeta(id),open:false});
    const all=[...rows.values()].map(t=>({...t,state:inboxStatus(t.id),processed:!!inboxRecord(t.id),todo:loadTodo(t.id)})).sort((a,b)=>Number(a.processed)-Number(b.processed)||Number(b.open)-Number(a.open)||Number(b.id===current?.id)-Number(a.id===current?.id)||a.title.localeCompare(b.title,'ru'));const archived=all.filter(t=>t.processed||(!t.open&&!t.todo.text.trim()));const sorted=all.filter(t=>!archived.includes(t)||showClosedHistory);
    const signature=JSON.stringify([historyId,showClosedHistory,archived.length,tabInventory!==null,sorted.map(({id,title,url,state,open,todo,processed})=>[id,title,url,state,open,todo,processed,chatBusy(id)])]);if(!force&&signature===todoSignature)return;todoSignature=signature;
    const make=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
    const head=make('div','task-heading');head.append(make('strong','','Задачи по чатам'),make('span','task-count',String(all.filter(t=>!t.processed&&t.todo.text.trim()).length)));const table=make('table','task-table');const tr=make('tr');tr.append(make('th','','Чат'),make('th','','Следующее действие'));const th=make('thead');th.append(tr);table.append(th);const body=make('tbody');table.append(body);const notice=make('div','task-notice');notice.setAttribute('role','status');
    let group='';for(const t of sorted){const nextGroup=t.processed?'Отработано':!t.open?'Закрытые вкладки':'';if(nextGroup!==group&&nextGroup){const hr=make('tr'),hc=make('td','task-muted',nextGroup);hc.colSpan=2;hr.append(hc);body.append(hr);}group=nextGroup;const row=make('tr'),left=make('td'),right=make('td'),title=make('div','task-name',t.title);title.title=t.title;left.append(title);if(!t.open)left.append(make('span','task-muted',tabInventory===null?'Сохранённый чат':'Закрытая вкладка'));
      const actions=make('div','task-actions'),hist=make('button','task-icon');hist.type='button';hist.textContent='▤';hist.title='История задач'+(t.todo.history.length?' ('+t.todo.history.length+')':'');hist.setAttribute('aria-label',hist.title);hist.setAttribute('aria-expanded',String(historyId===t.id));hist.onclick=()=>{historyId=historyId===t.id?null:t.id;renderTasks(true);};actions.append(hist);const statusButton=make('button','task-icon');statusButton.type='button';updateStatusButton(statusButton,t.id);statusButton.onclick=()=>openStatusPicker(t.id);const finish=make('button','task-icon');finish.type='button';finish.setAttribute('data-cg-task-archive',t.id);finish.setAttribute('aria-pressed',String(t.processed));finish.title=t.processed?'Вернуть чат в активные':'Закрыть чат (Отработано)';finish.setAttribute('aria-label',finish.title+': '+t.title);finish.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/>'+(t.processed?'<path d="m7 12 3 3 7-7"/>':'')+'</svg>';finish.disabled=chatBusy(t.id);finish.onclick=()=>{if(!setInboxDone(t.id,!t.processed,t))notice.textContent='Не удалось изменить отметку чата.';};actions.append(statusButton,finish);
      try{const u=new URL(t.url,location.origin);if(u.origin===location.origin&&chatId(u.pathname)===t.id){const link=make('a','task-icon','↗');link.href=u.href;link.target='_blank';link.rel='noopener';link.title='Открыть чат в новой вкладке';link.setAttribute('aria-label',link.title);actions.append(link);}}catch(_){}left.append(actions);
      const field=make('div','task-field'),check=make('input');check.type='checkbox';check.setAttribute('aria-label','Завершить задачу: '+t.title);check.disabled=!t.todo.text.trim();const input=make('input');input.type='text';input.placeholder='Следующее действие…';input.value=t.todo.text;input.setAttribute('aria-label','Задача: '+t.title);let rev=t.todo.rev;
      input.addEventListener('input',()=>{if(!gmRead(META_PREFIX+t.id,null)&&t.url)gmWrite(META_PREFIX+t.id,{id:t.id,title:t.title,url:t.url,state:t.state||'idle'});const saved=saveTodo(t.id,input.value,rev);if(saved){rev=saved.rev;t.todo=saved;check.disabled=!saved.text.trim();head.querySelector('.task-count').textContent=String(all.filter(r=>!r.processed&&r.todo.text.trim()).length);notice.textContent='';}else{notice.textContent='Задача изменилась в другой вкладке. Скопируй свой текст перед обновлением.';check.disabled=true;}});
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
    taskContent.replaceChildren(head,table,notice);if(archived.length){const archive=make('button','task-archive',`${showClosedHistory?'Скрыть':'Показать'} отработанные и закрытые (${archived.length})`);archive.type='button';archive.setAttribute('aria-expanded',String(showClosedHistory));archive.onclick=()=>{showClosedHistory=!showClosedHistory;if(!showClosedHistory&&archived.some(t=>t.id===historyId))historyId=null;renderTasks(true);};taskContent.append(archive);}if(tabInventory===null)taskContent.append(make('div','task-muted','Список открытых вкладок пока недоступен; показаны текущий чат и сохранённые задачи.'));
  }
  function syncTaskExpansion(){if(!taskBox)return;
    // Auto-open only when the left gutter is wide enough. A user's explicit choice wins.
    let enoughSpace=false;if(taskExpanded===null&&innerWidth>=1250){const main=document.querySelector('main,[role=main]');const content=main?.querySelector('article [data-message-author-role],article,[data-message-author-role]');const mr=main?.getBoundingClientRect(),cr=content?.getBoundingClientRect();const left=controlPosition?.x??((mr?.left||0)+16);enoughSpace=!!cr&&cr.left-left>=368;}
    const open=taskExpanded===null?enoughSpace:taskExpanded;const changed=taskBox.hidden===open;if(changed)taskBox.hidden=!open;const value=String(open);if(taskToggle.getAttribute('aria-expanded')!==value)taskToggle.setAttribute('aria-expanded',value);if(open){applyTaskSize();if(changed){todoSignature='';renderTasks();}}
  }

  const CHECK_DOCK_SVG='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m5 12 4 4 10-10"/></svg>';
  const BOOK_DOCK_SVG='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 6c-3-3-7-3-10-2v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 2Zm0 0v15"/></svg>';
  function notesLauncher(){return [...(document.getElementById('gpt-threads-root')?.shadowRoot?.querySelectorAll('.gp-saved-toolbar button')||[])].find(el=>el.textContent.trim()==='На будущее')||null;}
  let notesDockObserver=null,notesDockHost=null;
  function syncDockIntegrations(sh){
    const book=sh.getElementById('cg-tab-notes'),launcher=notesLauncher(),notesRoot=launcher?.getRootNode();
    if(book.hidden!==!launcher)book.hidden=!launcher;inboxAttr(actionControl,'data-cg-notes-docked',String(!!launcher));
    const host=notesRoot?.host||null;
    if(notesDockHost!==host){notesDockHost?.removeAttribute('data-cg-notes-docked');notesDockHost=host;}
    if(host)inboxAttr(host,'data-cg-notes-docked','true');
    if(host&&!notesDockObserver&&actionControl.parentNode){
      notesDockObserver=new MutationObserver(()=>{if(!actionControl.isConnected){notesDockHost?.removeAttribute('data-cg-notes-docked');notesDockHost=null;notesDockObserver.disconnect();notesDockObserver=null;}});
      notesDockObserver.observe(actionControl.parentNode,{childList:true});
    }
    if(notesRoot&&!notesRoot.getElementById('cg-tab-notes-dock-style')){
      const css=document.createElement('style');css.id='cg-tab-notes-dock-style';
      css.textContent=':host([data-cg-notes-docked="true"]) .gp-saved-toolbar{visibility:hidden!important;pointer-events:none!important}';
      notesRoot.append(css);
    }
    const slot=sh.getElementById('cg-workspace-auto-slot'),auto=slot.querySelector('#cg-auto-next-panel'),autoRoot=auto?.shadowRoot;
    if(slot.hidden!==!auto)slot.hidden=!auto;
    if(autoRoot&&!autoRoot.getElementById('cg-tab-auto-dock-style')){
      const css=document.createElement('style');css.id='cg-tab-auto-dock-style';css.textContent=':host([data-docked]) button{width:32px;min-width:32px;height:32px;padding:4px;justify-content:center;box-sizing:border-box}:host([data-docked]) button>span{display:none!important}';autoRoot.append(css);
    }
    const hints=sh.querySelector('.dock-hints'),id=currentChat(),processed=!!inboxRecord(id);
    for(const label of hints.children){const button=sh.getElementById(label.dataset.for);if(label.hidden!==!!button?.hidden)label.hidden=!!button?.hidden;if(label.dataset.for==='cg-tab-status-select')inboxText(label,processed?'Статус чата: вернуть в активные':'Статус чата: отработано');}
  }
  function configureVerticalDock(sh){
    const bar=sh.querySelector('.workspace-bar'),book=document.createElement('button');book.id='cg-tab-notes';book.type='button';book.innerHTML=BOOK_DOCK_SVG;book.title='Чат: сохранить на будущее';book.setAttribute('aria-label',book.title);book.onclick=()=>notesLauncher()?.click();book.hidden=true;bar.append(book);
    const expand=document.createElement('button');expand.type='button';expand.id='cg-tab-dock-expand';expand.setAttribute('data-cg-dock-expand','');expand.title='Панель: раскрыть инструменты';expand.setAttribute('aria-label',expand.title);expand.innerHTML='<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="m9 8 4 4-4 4"/></svg>';expand.onclick=()=>{const next=actionControl.getAttribute('data-cg-dock-expanded')!=='true';inboxAttr(actionControl,'data-cg-dock-expanded',String(next));expand.setAttribute('aria-expanded',String(next));positionActionControl();};bar.prepend(expand);
    const grip=bar.querySelector('.grip');grip.id='cg-tab-dock-grip';
    const defs=[['cg-tab-dock-grip','Панель: переместить'],['cg-tab-status-select','Статус чата: отработано'],['cg-tab-manual','Вкладка: надо подумать'],['cg-tab-task-toggle','Чат: задачи'],['cg-tab-notes','Чат: сохранить на будущее'],['cg-workspace-auto-slot','Чат: автопродолжение'],['cg-tab-rename','Вкладка: переименовать'],['cg-tab-settings-button','Панель: настройки']];
    const hints=document.createElement('div');hints.className='dock-hints';hints.setAttribute('aria-hidden','true');
    for(const [id,title] of defs){const b=sh.getElementById(id);bar.append(b);const label=document.createElement('span');label.dataset.for=id;label.textContent=title;hints.append(label);if(b.matches('button')){b.removeAttribute('title');b.setAttribute('aria-label',title);}}
    bar.append(hints);sh.getElementById('cg-tab-status-select').innerHTML=CHECK_DOCK_SVG;
  }
  function renderActionControl() {
    if(!actionControl){
      actionControl=document.createElement('div');actionControl.id='cg-tab-action-control';
      const sh=actionControl.attachShadow({mode:'open'});
      sh.innerHTML=`<style>
      :host{position:fixed;top:54px;left:16px;display:block;z-index:2147483001;pointer-events:none;color-scheme:light dark;font:13px/1.35 system-ui,sans-serif;color:var(--text-primary,CanvasText)}*{box-sizing:border-box}[hidden]{display:none!important}.workspace-bar{display:flex;align-items:center;gap:3px;flex-wrap:wrap;width:max-content;max-width:calc(100vw - 16px);pointer-events:auto}button,a.task-icon{border:0;background:transparent;color:inherit;font:inherit;border-radius:8px;cursor:pointer;min-height:32px;min-width:32px;display:inline-flex;align-items:center;justify-content:center;text-decoration:none;padding:4px 7px;white-space:nowrap}button:hover,a.task-icon:hover{background:color-mix(in srgb,currentColor 8%,transparent)}button:focus-visible,a:focus-visible,input:focus-visible{outline:2px solid #6489DA;outline-offset:2px}button:disabled{opacity:.42;cursor:default}button[aria-pressed=true]{background:color-mix(in srgb,#A21CAF 12%,transparent);color:var(--text-primary,CanvasText)}.workspace-bar svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}.grip{cursor:grab;touch-action:none;opacity:.65}.task-box{pointer-events:auto;background:var(--main-surface-primary,Canvas);color:var(--text-primary,CanvasText);width:min(360px,calc(100vw - 16px));max-width:calc(100vw - 16px);max-height:var(--task-max-height,calc(100vh - 100px));display:flex;flex-direction:column;overflow:hidden;border-radius:12px;box-shadow:0 6px 24px #0002,0 0 0 1px #8882;margin-top:8px;padding:0}.task-content{overflow:auto;min-height:0;flex:1;padding:12px}.task-resize{align-self:flex-end;min-height:20px!important;min-width:24px!important;height:20px;padding:0 4px!important;cursor:nwse-resize;touch-action:none;flex:none;opacity:.65}.task-resize svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round}.task-heading{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}.task-count,.task-muted{font-size:11px;color:var(--text-secondary,GrayText)}.task-table{table-layout:fixed;width:100%;border-collapse:collapse}.task-table th{text-align:left;font-size:11px;color:var(--text-secondary,GrayText);font-weight:500;padding:5px 3px}.task-table th:first-child{width:40%}.task-table td{border-top:1px solid #8882;padding:8px 3px;vertical-align:top;overflow-wrap:anywhere}.task-name{font-weight:550;overflow-wrap:anywhere}.task-actions{display:flex;flex-wrap:wrap;gap:2px}.task-icon svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}.task-icon{min-width:28px!important;min-height:28px!important;padding:3px!important;font-size:14px}.task-field{display:flex;gap:5px;align-items:center}.task-field input[type=checkbox]{width:24px;height:24px;flex:none;accent-color:#438528}.task-field input[type=text]{min-width:0;width:100%;border:0;border-bottom:1px solid #8884;background:transparent;color:inherit;font:inherit;padding:5px 2px}.task-field input::placeholder{color:var(--text-secondary,GrayText);opacity:1}.task-history{background:color-mix(in srgb,currentColor 4%,transparent)}.task-history-item{padding:5px;display:flex;align-items:flex-start;gap:3px}.task-history-text{flex:1;min-width:0;overflow-wrap:anywhere;padding-top:5px}.task-history-undo,.task-history-delete{flex:none}.task-history-delete:hover{color:#b91c1c}.task-notice{font-size:12px;overflow-wrap:anywhere}.task-notice:empty{display:none}.task-archive{font-size:12px;color:var(--text-secondary,GrayText);margin-top:5px}@media(max-width:520px){.task-box{margin-top:44px}}#cg-tab-settings-button{color:light-dark(#74488b,#c6a5d7)}
      :host{display:block}.workspace-bar{display:flex;position:relative;flex-direction:column;align-items:center;flex-wrap:nowrap;gap:3px;width:36px;padding:2px;box-sizing:border-box;background:var(--main-surface-primary,Canvas);border-radius:8px;box-shadow:0 0 0 1px #8882}.workspace-bar>button{width:32px;height:32px;min-width:32px;min-height:32px;padding:4px;flex:none}.workspace-bar>span[id]{width:32px;height:32px;display:flex;align-items:center;justify-content:center}.workspace-bar .grip{order:-1}.dock-hints{position:absolute;top:2px;left:calc(100% + 4px);display:grid;grid-auto-rows:32px;gap:3px;width:max-content;max-width:min(340px,calc(100vw - 56px));padding:0 9px;border-radius:8px;background:var(--main-surface-primary,Canvas);box-shadow:0 4px 16px #0002,0 0 0 1px #8882;visibility:hidden;opacity:0;pointer-events:none;transition:opacity 0s .3s,visibility 0s .3s;z-index:3}.dock-hints span{display:flex;align-items:center;white-space:nowrap;font:inherit}.workspace-bar:hover .dock-hints,.workspace-bar:focus-within .dock-hints{visibility:visible;opacity:1}.workspace-bar:not(:hover):not(:focus-within) .dock-hints{transition-delay:0s}.task-box{position:absolute;left:44px;top:0;margin:0;max-width:var(--cg-task-available,calc(100vw - 56px))}.workspace-bar>button[data-cg-dock-expand]{display:none}:host([data-cg-dock-compact=true]) .workspace-bar>button[data-cg-dock-expand]{display:inline-flex;order:-2}:host([data-cg-dock-compact=true]:not([data-cg-dock-expanded=true])) .workspace-bar>:not([data-cg-dock-expand]){display:none!important}:host([data-cg-dock-compact=true]) .dock-hints{top:37px}:host([data-cg-dock-compact=true]:not([data-cg-dock-expanded=true])) .task-box{display:none!important}
      </style><div class="workspace-bar"><button type="button" class="grip" title="Переместить панель" aria-label="Переместить панель"><svg viewBox="0 0 24 24"><path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke-width="3"/></svg></button><button type="button" id="cg-tab-manual" aria-label="Надо подумать" aria-pressed="false">${BRAIN_SVG}</button><button id="cg-tab-status-select" type="button" title="Изменить статус" aria-label="Изменить статус"></button><button id="cg-tab-settings-button" type="button" title="Настройки уведомлений" aria-label="Настройки уведомлений"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M9.5 2h5l.6 3.2 2 .9 2.8-1.6 2.5 4.3-2.5 2v2.4l2.5 2-2.5 4.3-2.8-1.6-2 .9-.6 3.2h-5l-.6-3.2-2-.9-2.8 1.6-2.5-4.3 2.5-2v-2.4l-2.5-2 2.5-4.3 2.8 1.6 2-.9z"/></svg></button><button id="cg-tab-rename" type="button" title="Переименовать вкладку" aria-label="Переименовать вкладку"><svg viewBox="0 0 24 24"><path d="m4 16 12-12 4 4L8 20H4zM14 6l4 4"/></svg></button><button id="cg-tab-task-toggle" type="button" title="Задачи по чатам" aria-label="Задачи по чатам" aria-expanded="false"><svg viewBox="0 0 24 24"><path d="m3 6 2 2 3-4m-5 9 2 2 3-4m-5 9 2 2 3-4M11 6h10M11 13h10M11 20h10"/></svg></button><span id="cg-workspace-auto-slot"></span></div><section class="task-box" aria-label="Задачи по чатам" hidden><div class="task-content"></div><button type="button" class="task-resize" aria-label="Изменить размеры окна задач" title="Изменить размеры окна задач (перетащи угол или используй стрелки)"><svg viewBox="0 0 16 16"><path d="M4 13L13 4M8 13l5-5M12 13l1-1"/></svg></button></section>`;
      configureVerticalDock(sh);
      taskBox=sh.querySelector('.task-box');taskContent=sh.querySelector('.task-content');bindTaskResize(sh.querySelector('.task-resize'));taskToggle=sh.getElementById('cg-tab-task-toggle');taskToggle.onclick=()=>{taskExpanded=taskBox.hidden;gmWrite(OPEN_KEY,taskExpanded);syncTaskExpansion();updateWorkspaceInventory();positionActionControl();};
      sh.getElementById('cg-tab-rename').onclick=()=>{renameTab();updateWorkspaceInventory();};
      bindControlDrag(sh);
      sh.getElementById('cg-tab-manual').addEventListener('click',toggleAction);
      sh.getElementById('cg-tab-status-select').onclick=()=>{const id=currentChat();if(id)setInboxDone(id,!inboxRecord(id));};
      sh.getElementById('cg-tab-settings-button').addEventListener('click',openSettings);
    }
    if(!actionControl.isConnected)document.documentElement.append(actionControl);
    syncTaskExpansion();
    positionActionControl();
    const b=actionControl.shadowRoot.getElementById('cg-tab-manual');const active=displayStatus()==='action',enabled=canMarkAction();
    const finish=actionControl.shadowRoot.getElementById('cg-tab-status-select'),id=currentChat(),processed=!!inboxRecord(id);
    {const disabled=!validInboxId(id)||chatBusy(id);if(finish.disabled!==disabled)finish.disabled=disabled;}inboxAttr(finish,'aria-pressed',String(processed));inboxAttr(finish,'aria-label',processed?'Статус чата: вернуть в активные':'Статус чата: отработано');
    syncDockIntegrations(actionControl.shadowRoot);
    actionControl.shadowRoot.getElementById('cg-tab-rename').disabled=!currentChat();
    const label=active?'Вкладка: снять отметку «Надо подумать»':enabled?'Вкладка: надо подумать':'Вкладка: надо подумать (после завершения ответа)';
    if(b.disabled===enabled)b.disabled=!enabled;
    if(b.getAttribute('aria-pressed')!==String(active))b.setAttribute('aria-pressed',String(active));
    if(b.getAttribute('aria-label')!==label)b.setAttribute('aria-label',label);
  }
  function toggleAction() {
    if(route!==location.pathname) scan();
    // The foreground interaction already acknowledges a green answer; menu commands
    // can be invoked without a pointer event inside the document.
    if(state==='done'&&foreground()) acknowledge();
    if(!canMarkAction()) { alert('Отметка доступна в сохранённом чате после завершения ответа.'); return; }
    if(manualStatus(currentChat())){if(!setManualStatus(currentChat(),displayStatus()==='action'?'auto':'action'))alert('Не удалось изменить статус.');return;}
    const removing=displayStatus()==='action';
    if(!storeAction(!removing)) { alert('Не удалось сохранить отметку. Открой сохранённый чат.'); return; }
    // Keep the automatic wait signal independent of the manual visual state.
    // On removal, restore the waiting state if the completed answer still requires action.
    const pair=currentPair();
    setState(removing?(pair.matching&&pair.ready&&waitingMarker(pair.assistant?.el)?'awaiting':'viewed'):'action');
  }
  function renderTitle() {
    if(appliedTitle===null||document.title!==appliedTitle) baseTitle=document.title;
    const displayTitle=readAlias()||baseTitle;
    const visual=displayStatus();
    const local=visual==='done'||visual==='awaiting'?visual:null;
    const localLabel=STATUS_LABELS[visual]||'';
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
      <hr><div class="line"><button id="renameTab" type="button">Переименовать вкладку</button><button id="resetTitle" type="button">Сбросить имя</button></div><div class="line"><button id="manualAction" type="button" style="display:inline-flex;align-items:center;gap:6px"><span style="display:inline-flex;width:18px;height:18px">${BRAIN_SVG}</span><span id="manualActionLabel">Надо подумать</span></button></div><p id="tabInfo"></p><label class="check"><input id="inboxEnabled" type="checkbox">Инбокс в боковой панели</label><p>Чекбокс выбирает чат без сетевого запроса. Кнопка «В архив» архивирует выбранные чаты без дополнительного диалога. Старые локальные отметки доступны в диалоге «Архив». Закреплённые, проектные и выполняющиеся чаты защищены.</p>
      <p>Пурпурная отметка «Надо подумать» — ручная, доступна также при ожидании действия. Снимается вручную или при новой генерации; сама не запускает звук. Синяя точка — непрочитанный ответ; после просмотра значок приглушается. Красное ожидание можно снять через «Изменить статус» → «Прочитано» без нового сообщения. Ручной статус действует до новой генерации или сброса в автоматический. Другие вкладки не меняют свой цвет и не дублируют звук. Настройки сохраняются автоматически.</p><p id="message" role="status" aria-live="polite"></p></section></div>`;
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
      el('manualActionLabel').textContent=displayStatus()==='action'?'Снять отметку':'Надо подумать';
      el('manualAction').style.color=displayStatus()==='action'?'#A21CAF':'';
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
    const displayState = Date.now() < diagnosticUntil ? diagnosticState : displayStatus();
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
  // A conversation ceiling is a terminal UI warning, not a completed answer.
  // Never match general rate limits, ordinary answer text, or a disabled Send alone.
  function isConversationLimitText(value) {
    const t=String(value||'').replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/\s+/g,' ').trim();
    if(t.length>500)return false;
    return /^(?:you['’]ve|you have) reached the maximum (?:length (?:for|of) this (?:conversation|chat)|number of (?:prompts|messages) (?:allowed )?(?:for|in) this (?:conversation|chat))\b/i.test(t)
      || /^(?:(?:вы )?достигли максимальн(?:ой длины|ого количества (?:сообщений|запросов))|достигнут[ао]? максимальн(?:ая длина|ое количество (?:сообщений|запросов))|достигнут (?:предельный|максимальный) (?:размер|лимит))\s+(?:(?:разреш[её]нн\w*|допустим\w*)\s+)?(?:(?:для|в)\s+)?(?:(?:этого|этом|данного|данном|текущего|текущем)\s+)?(?:чата|чате|разговора|разговоре|диалога|диалоге|беседы|беседе|переписки|переписке)(?=[\s,.!…]|$)/iu.test(t);
  }
  function conversationLimitNotice() {
    const structured='[role="alert"],[role="status"],[data-testid*="error" i],[data-testid*="conversation-limit" i]';
    const excluded='[data-message-author-role="user"],[data-user-message-bubble],.markdown,[data-response-body],[contenteditable="true"],textarea,pre,code,blockquote';
    const transcript='[data-message-author-role],[data-turn-key],section[data-turn],[data-chatgpt-search-unit-key]';
    for(const el of document.querySelectorAll(structured+',main p')) {
      if(el.closest(excluded)||(!el.matches(structured)&&el.closest(transcript)))continue;
      if(isConversationLimitText(el.textContent)&&visible(el))return true;
    }
    return false;
  }
  let ceilingProbeChat=null, ceilingProbeAt=0;
  function settleConversationLimit(stop,stream,now,newRequest=false) {
    const id=currentChat();
    if(!validInboxId(id)||stop||stream)return false;
    const old=chatRecord(id), running=state==='running';
    // A previously handled permanent ceiling must not reapply a mark the user cleared.
    if(old.conversationLimitSeen===true&&!running&&!newRequest)return true;
    // Reuse the existing scan, with bounded DOM probing on long transcripts.
    if(ceilingProbeChat===id&&now-ceilingProbeAt<1000)return false;
    ceilingProbeChat=id;ceilingProbeAt=now;
    if(!conversationLimitNotice())return false;
    const shouldMark=!old.done&&(running||(!manualStatus(id)&&!savedAction()));
    const next={...old,conversationLimitSeen:true};
    if(shouldMark)next.manual='awaiting';
    const saved=gmWrite(INBOX_PREFIX+id,next);
    absentSince=null;cancelled=false;seenBusy=false;fallbackRunning=false;sendAt=0;
    waitCandidate=null;waitSince=null;source='conversation-length-limit';
    // Red is a persistent attention mark, not a successful response. Respect existing marks.
    setState(!saved&&shouldMark?'awaiting':'idle');publish('idle');
    return true;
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
    reconcileLegacyAction();
    const stop = stopButton(), stream = !!streaming(assistant);
    const newUser = !!userKey && userKey !== lastUser && (lastUser !== null || (sendAt > 0 && now - sendAt < 15000));
    const priorAssistant = lastAssistant;
    lastUser = userKey; lastAssistant = assistantKey;
    previousStop = stop || null;
    // A reused composer Stop can belong to the new route. Current-turn evidence overrides the stale-node guard.
    if (ignoredStop && stop === ignoredStop && !stream && !pair.inProgress && !(newUser && sendAt > 0 && now - sendAt < 15000)) {
      source = 'ignored-previous-route-stop'; render(); return;
    }
    ignoredStop = null;
    if (settleConversationLimit(stop,stream,now,newUser&&sendAt>0&&now-sendAt<15000)) {
      render(); refreshTabControls(); return;
    }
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
  GM_registerMenuCommand('Архив чатов', () => openNativeArchive(null,'done'));
  GM_registerMenuCommand('Диагностика: скопировать состояние', () => {
    const stop = stopButton(), assistant = currentPair().assistant;
    const controls = [...document.querySelectorAll(CONTROL)].filter(el => visible(el) && (el.closest(COMPOSER) || el.id === 'composer-submit-button' || isStop(el))).slice(-20).map(el => ({id: el.id || '', testid: el.getAttribute('data-testid') || '', label: el.getAttribute('aria-label') || '', title: el.getAttribute('title') || ''}));
    const data = JSON.stringify({version:VERSION, state, source, visualState:displayStatus(),manualStatus:manualStatus(currentChat()),conversationLengthLimit:conversationLimitNotice(),manualLock:{busy:chatBusy(currentChat()),pairInProgress:!!currentPair().inProgress,remoteRunning:remoteRunning(currentChat()),localRunning:state==='running'},inbox:{enabled:gmRead(INBOX_ENABLED,true)!==false,rows:inboxRows.size,error:inboxError,layout:inboxLayoutReport()}, scans:scanCount, stop:!!stop, ignoredPreviousStop:!!ignoredStop&&stop===ignoredStop, stream:!!streaming(assistant), newTurnFallback:fallbackRunning, iconLinks:document.head.querySelectorAll(ICON).length, ownIcon:!!ownedIcon?.isConnected, iconBlocked, titlePrefix:document.title.match(prefix)?.[0]?.trim() || '', lastError, sound:prefs.sound, notificationSettings:prefs, remoteNoticeCount:remoteNotices.length, audioState:audio?.state || 'not-initialized', controls}, null, 2);
    try { GM_setClipboard(data, 'text'); alert('Диагностика скопирована. Вставь её в чат.'); } catch (_) { alert(data); }
  });
  if(savedAction()) setState('action');
  publish('idle');
  lastUser = currentPair().user?.key || null; lastAssistant = currentPair().assistant?.key || null;
  refreshNotifications();
  scan();
})();
