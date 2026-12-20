// ==UserScript==
// @name         ChatGPT — авто-next после ответа
// @namespace    local.chatgpt.auto-next
// @version      1.4.0
// @description  Автоматический клик по единой кнопке «го» после нового завершённого ответа; число повторов или режим до результата на вкладку.
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @updateURL    https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_auto_next.user.js
// @downloadURL  https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_auto_next.user.js
// ==/UserScript==
(() => {
  'use strict';
  const root = document.documentElement;
  if (root.dataset.cgAutoNextInstalled) return;
  root.dataset.cgAutoNextInstalled = '1.4.0';
  const GO = '#tm-chatgpt-go-button';
  const findGoButton = () => {const b=document.querySelector(GO);return b?.dataset.cgGoProtocol==='mention-v3'?b:null;};
  const CONTROL = 'button,[role="button"]';
  const COMPOSER = 'form,[data-type="unified-composer"],[data-testid="composer"],#composer-background,#composer';
  const STOP = '[data-testid="stop-button"],button[aria-label="Stop generating" i],button[aria-label="Stop streaming" i],button[aria-label="Остановить генерацию" i],button[aria-label="Остановить ответ" i]';
  const STOP_LABEL = /^(?:stop(?: (?:generating|streaming|response|generation|answer|the response|the generation))?|cancel generation|(?:остановить|прекратить|прервать)(?: (?:генерацию|ответ|выполнение|формирование ответа|создание ответа|генерацию ответа|потоковую передачу|выполнение запроса))?)[.!…]?$/iu;
  const SEND = '[data-testid="send-button"],button[aria-label="Send prompt" i],button[aria-label="Send message" i],button[aria-label="Отправить" i],button[aria-label="Отправить запрос" i],button[aria-label="Отправить сообщение" i]';
  const STREAM = '.result-streaming,[data-is-streaming="true"],[data-streaming="true"]';
  // The user's real v1.3.7 diagnostic (2026-12-02) shows this transcript structure.
  const MODERN_USER = '[data-turn-key] [data-user-message-bubble]';
  const MODERN_ASSISTANT = '[data-turn-key] [data-chatgpt-assistant-response],[data-turn-key] [data-final-response]';
  const USER = '[data-message-author-role="user"],[data-turn="user"],[data-turn-role="user"],[data-role="user"]:not(time),[data-message-role="user"],[data-author-role="user"],' + MODERN_USER;
  const ASSISTANT = '[data-message-author-role="assistant"],[data-turn="assistant"],[data-turn-role="assistant"],[data-role="assistant"]:not(time),[data-message-role="assistant"],[data-author-role="assistant"],' + MODERN_ASSISTANT;
  const COMPLETE = '[data-testid="copy-turn-action-button"],[data-testid="good-response-turn-action-button"],[data-testid="bad-response-turn-action-button"],[data-testid="regenerate-turn-action-button"],[data-testid="copy-response-button"],[data-testid="good-response-button"],[data-testid="bad-response-button"],[data-testid="regenerate-response-button"]';
  const TURN_WRAP = '[data-turn-id],[data-turn-id-container],[data-turn],[data-turn-role],[data-role="user"]:not(time),[data-role="assistant"]:not(time),[data-message-role],[data-author-role],[data-testid^="conversation-turn-"],article';
  const ROLE_HEADING = {user:/^(?:you said|you|вы сказали|вы|ты|ты сказала|ты сказал):?$/iu,assistant:/^(?:chatgpt said|chatgpt|chatgpt сказал|chatgpt ответил):?$/iu};
  const COMPLETE_LABEL = /^(?:good response|bad response|regenerate(?: response| answer)?|thumbs up|thumbs down|copy(?: response| answer)?|хороший ответ|плохой ответ|ответ хороший|ответ плохой|нравится|не нравится|повторить ответ|создать ответ заново|сгенерировать заново|копировать(?: ответ)?|скопировать(?: ответ)?)[.!…]?$/iu;
  const bodySelector = '[data-message-content],.markdown,.whitespace-pre-wrap';
  const nodeKeys = new WeakMap(); let nodeSerial=0;
  const localKey = el => { if(!nodeKeys.has(el)) nodeKeys.set(el,'node:'+ ++nodeSerial); return nodeKeys.get(el); };
  const EDITORS = ['.ProseMirror[data-composer-markdown][contenteditable="true"]','[data-composer-input] [contenteditable="true"]','#prompt-textarea[contenteditable="true"]','form[data-type="unified-composer"] [contenteditable="true"]','textarea[name="prompt-textarea"]'];
  const ATTACH = '[data-testid*="attachment-preview" i],[data-testid*="attachment-chip" i],[data-testid*="remove-attachment" i],[data-testid*="file-preview" i],[data-testid*="upload-preview" i],[data-testid*="remove-file" i],[aria-label*="remove attachment" i],[aria-label*="удалить вложение" i]';
  const ERROR = '[data-testid="conversation-turn-error"],[data-testid="error-message"],[data-testid="retry-button"],[data-testid="message-error"],[data-testid="turn-error"]';
  const STOP_PHRASE = 'ЗАДАЧА ПОЛНОСТЬЮ ЗАВЕРШЕНА. РЕЗУЛЬТАТ ПОЛУЧЕН.';
  const WAIT_PHRASE = 'ТРЕБУЕТСЯ ДЕЙСТВИЕ ПОЛЬЗОВАТЕЛЯ.';
  // Inspect the assistant's final prose, not resource cards or UI appended to it.
  // Never treat code, quotations or list items as a standalone control marker.
  const MARKER_SKIP='[hidden],[aria-hidden="true"],[class~="sr-only"],[class~="hidden"],button,[role="button"],[data-cg-file-actions],[class~="group/resource-row"],script,style,svg';
  const MARKER_BLOCK=/^(?:address|article|aside|blockquote|div|dl|dt|dd|figcaption|figure|footer|h[1-6]|header|li|main|ol|p|pre|section|table|tbody|td|th|tr|ul)$/i;
  function terminalMarker(el) {
    if(!el)return {kind:null,source:'none',readable:false};
    const excluded=e=>e.matches(MARKER_SKIP)||e.style?.display==='none'||e.style?.visibility==='hidden';
    const roots=(el.matches('[data-dil-response]')?[el]:[...el.querySelectorAll('[data-dil-response]')]).filter(e=>{
      for(let p=e;p;p=p.parentElement){if(excluded(p))return false;if(p===el)break;}return true;
    });
    const body=roots.at(-1)||el, source=roots.length?'dil':'body';
    let line='', forbidden=false,last=null;
    const flush=()=>{const v=line.replace(/[\u200B-\u200D\uFEFF]/g,'').trim();if(v)last={text:v,forbidden};line='';forbidden=false;};
    function walk(node,blocked=false){
      if(node.nodeType===3){
        const pieces=String(node.nodeValue||'').replace(/[\u200B-\u200D\uFEFF]/g,'').split(/\r\n?|\n/);
        for(let i=0;i<pieces.length;i++){if(i)flush();line+=pieces[i];if(blocked&&pieces[i].trim())forbidden=true;}return;
      }
      if(node.nodeType!==1||excluded(node))return;
      const tag=node.localName;
      if(tag==='br'){flush();return;}
      const block=MARKER_BLOCK.test(tag);
      if(block)flush();
      const quote=blocked||node.matches('pre,code,blockquote,li,q');
      for(const child of node.childNodes)walk(child,quote);
      if(block)flush();
    }
    walk(body);flush();
    return {kind:!last||last.forbidden?null:last.text===WAIT_PHRASE?'wait':last.text===STOP_PHRASE?'stop':null,source,readable:!!last};
  }
  function stopForMarker(s,stage) {
    const m=terminalMarker(s.a?.el);
    if(!m.kind)return false;
    diagRecord(m.kind==='wait'?'awaiting-user':'result-marker',{stage,source:m.source,user:diagAlias(targetUser),assistant:diagAlias(key(s.a))});
    off(m.kind==='wait'?WAIT_NOTE:'Задача завершена: получена стоп-фраза');
    return true;
  }
  const WAIT_NOTE = 'Ожидание решения пользователя';
  let pendingGo = null;
  document.addEventListener('cg-go-send-intent',()=>{
    if(phase==='confirm') pendingGo=findGoButton()?.dataset.goCommand||null;
  });
  const isGoCommand = value => !!pendingGo && String(value||'').replace(/[\u200B-\u200D\uFEFF]/g,'').trim()
    .replace(/^@?\$?2-orchestrator\s*/u,'').replace(/\s+/g,' ')===pendingGo;
  const QUIET_MS = 4000, RAIL_QUIET_MS = 10000, CONFIRM_MS = 20000;
  let untilMode = true; // Panel always starts unlimited; finite mode remains available in the menu.
  let limitValue = '3';
  let remaining = 0, sent = 0, phase = 'off', note = 'Выключено', route = location.pathname;
  let baselineUser = null, baselineAnswer = null, targetUser = null, candidate = null;
  let candidateText = '', quietSince = 0, deadline = 0, clickedUser = null, timer = null, sendAt = 0;
  let trackedUser=null, clickedTurn=null;
  // One initial submission in an empty, not-yet-addressed chat may cause
  // several SPA URL assignments. Keep its identity separate from sendAt,
  // which is intentionally reset by track(). Never carry it to a later send.
  let creation=null, routePending=null;
  const ROUTE_SETTLE_MS=350, ROUTE_PROOF_MS=5000;
  let recoveryRun='', recoveryAttempts=0, recoveryAt=0, recoveryVisibility='';
  const RECOVERY_FAST_MS=1500, RECOVERY_BACKOFF_MS=30000;
  let last = {}, baselineUserTurn=null, observation='Не начато';
  let armedRun='', consumedRun='', runInitialAnswer=null, runInitialText='';
  let sourceRoot=document, sourceInfo={kind:'document',pairs:0,accessibleFrames:0,inaccessibleFrames:0};
  // Tab-local storage; never transfer an active chain to another conversation.
  const STORAGE_KEY='cg-auto-next-session-v1';
  let storageStatus='available', lastSaved='', pendingRestore=null;
  // Diagnostic instrumentation only. No changes to click eligibility or the state machine.
  const diagBoot=Date.now(), diagEvents=[], diagSnapshots=[];
  let diagDropped=0, diagLast='', diagLastSnapshotKey='', diagLastProbe=0, diagLastState=null;
  const diagAliases=new Map(); let diagSerial=0;
  function diagAlias(v){if(!v)return null;if(!diagAliases.has(v)){if(diagAliases.size>=600)diagAliases.delete(diagAliases.keys().next().value);diagAliases.set(v,'ref-'+ ++diagSerial);}return diagAliases.get(v);}
  function diagRecord(type,data={}){if(diagEvents.length>=300){diagEvents.shift();diagDropped++;}diagEvents.push({ms:Date.now()-diagBoot,type,...data});}
  function diagFailure(where,e){diagRecord('script-error',{where,name:/^[A-Za-z]+Error$/.test(e?.name||'')?e.name:'Error',locations:[...String(e?.stack||'').matchAll(/:(\d+):(\d+)\)?(?:\n|$)/g)].slice(0,8).map(m=>[+m[1],+m[2]])});}
  function diagState(s){
    const sig=s?.signal||statusSignal(), marker=s?.a?terminalMarker(s.a.el):null;
    return {phase,note,observation,sent,remaining,untilResult:untilMode,mode:untilMode?'until-result':'count',restorePending:!!pendingRestore,
      visible:document.visibilityState,focused:document.hasFocus(),routeMatches:route===location.pathname,creationPending:!!creation,routePending:!!routePending,
      signal:sig?{version:sig.version,kind:sig.kind,changed:!!sig.changed,run:diagAlias(sig.run),armed:sig.run===armedRun,consumed:sig.run===consumedRun}:null,
      user:diagAlias(key(s?.u)),assistant:diagAlias(key(s?.a)),baselineUser:diagAlias(baselineUser),baselineAnswer:diagAlias(baselineAnswer),targetUser:diagAlias(targetUser),candidate:diagAlias(candidate),clickedUser:diagAlias(clickedUser),
      busy:s?.busy??null,stop:s?.stop??null,stream:s?.stream??null,matching:s?.matching??null,complete:s?.complete??null,railComplete:s?.railComplete??null,error:s?.error??null,sharedReady:s?bridgeReady(s):null,
      source:s?{...sourceInfo}:null,rail:s?.u?.source==='rail-transcript'?{userTurn:diagAlias(s.u.railKey),userMessage:diagAlias(s.u.messageKey),assistantTurn:diagAlias(s.a?.railKey),responseCount:s.a?.responseCount??0,finalBody:!!s.a?.finalBody,turnState:s.u.turnState,hasStableUserId:!!s.u.messageKey}:null,userChars:s?.u?textOf(s.u.el).length:0,assistantChars:s?.a?textOf(s.a.el).length:0,
      finalWaitPhrase:marker?marker.kind==='wait':null,
      finalStopPhrase:marker?marker.kind==='stop':null,
      markerSource:marker?.source??null,markerReadable:marker?.readable??null,
      quietRequiredMs:s?.a?.source==='rail-transcript'?RAIL_QUIET_MS:QUIET_MS,quietMs:quietSince?Math.max(0,Date.now()-quietSince):null,quietRemainingMs:quietSince?Math.max(0,(s?.a?.source==='rail-transcript'?RAIL_QUIET_MS:QUIET_MS)-(Date.now()-quietSince)):null,confirmMs:phase==='confirm'?Math.max(0,deadline-Date.now()):null,sendAgeMs:sendAt?Date.now()-sendAt:null};
  }
  function diagStateChanged(s,stage){
    try{const d=diagState(s);diagLastState=d;const stable={...d};delete stable.quietMs;delete stable.quietRemainingMs;delete stable.confirmMs;delete stable.sendAgeMs;
      // Length can change every token: keep phase/signal transitions, not every streamed token.
      if(d.busy){delete stable.assistantChars;delete stable.finalStopPhrase;delete stable.finalWaitPhrase;}
      const k=JSON.stringify(stable);if(k!==diagLast){diagLast=k;diagRecord('state',{stage,state:d});}
      const sk=JSON.stringify([d.phase,d.signal?.kind,d.signal?.run,d.busy,!!d.user,!!d.assistant]);
      if(sk!==diagLastSnapshotKey&&phase!=='off'&&(Date.now()-diagLastProbe>=1500||!diagSnapshots.length||d.signal?.kind==='done')){
        diagLastSnapshotKey=sk;diagLastProbe=Date.now();diagTakeProbe(stage);
      }
    }catch(e){diagFailure('diagnostic-state',e);}
  }
  // Structural values only; never export text nodes, HTML, URLs, editor values, arbitrary labels or IDs.
  function diagToken(v){return String(v||'').slice(0,160).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,'[uuid]').replace(/[0-9a-f]{16,}/gi,'[hex]').replace(/\d{7,}/g,'[number]').replace(/[A-Za-z0-9_-]{48,}/g,'[token]').replace(/[^\w\-.:/#%\[\]()+*=!@&,~|]/g,'?');}
  function diagDescribe(el){
    const attrs={};for(const a of el.getAttributeNames()){
      const v=el.getAttribute(a)||'';
      if(/(?:https?:\/\/|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.test(v)){attrs[a]='[redacted]';continue;}
      if(/^(data-testid|data-test-id|data-cy|data-role|data-author|data-speaker|data-message-type|data-content-type|data-turn|data-turn-role|data-message-role|data-author-role|data-message-author-role|role|slot|part|aria-hidden|aria-expanded|aria-busy|aria-live|data-is-streaming|data-streaming)$/.test(a))attrs[a]=diagToken(v);
      else if(/^(aria-label|title|data-tooltip)$/.test(a)){if(STOP_LABEL.test(v.trim())||COMPLETE_LABEL.test(v.trim())||/^(send(?: prompt| message)?|отправить(?: сообщение| запрос)?|you said|chatgpt said|вы сказали|chatgpt сказал)$/iu.test(v.trim()))attrs[a]=v;else attrs[a]='[present]';}
      else if(a==='id')attrs.id=/^(?:tm-chatgpt-[\w-]+|cg-[\w-]+|main|page-header|composer(?:-[\w-]+)?|prompt-textarea|thread|conversation|root|__next|stage-slideover-sidebar)$/.test(v)?v:'[present]';
    }
    let rect=null,shown=false;try{const r=el.getBoundingClientRect();rect=[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)];shown=visible(el);}catch(_){}
    return {tag:el.localName,classes:[...el.classList].slice(0,30).map(diagToken),attrs,attributeNames:el.getAttributeNames().slice(0,45),children:el.childElementCount,rect,visible:shown,shadowOpen:!!el.shadowRoot,sibling:el.parentElement?[...el.parentElement.children].indexOf(el):null};
  }
  function diagProbe(){
    const roots=[{r:document,kind:'document',parent:null}], frameInfo=[], seen=new Set([document]), nodes=[], nodeIds=new WeakMap();
    let truncated=false, totalTextNodes=0;
    function ref(el){if(!el||el.nodeType!==1)return null;if(!nodeIds.has(el)){if(nodes.length>=2200){truncated=true;return null;}nodeIds.set(el,nodes.length);nodes.push(diagDescribe(el));}return nodeIds.get(el);}
    function path(el){const a=[];for(let i=0;el&&i<28;i++){a.push(ref(el));el=el.parentElement||el.getRootNode()?.host||null;}return a.filter(x=>x!==null);}
    for(let i=0;i<roots.length;i++){
      const entry=roots[i];for(const el of entry.r.querySelectorAll('*')){
        if(el.id==='cg-auto-next-panel')continue;
        if(el.shadowRoot&&!seen.has(el.shadowRoot)){if(roots.length>=40){truncated=true;break;}seen.add(el.shadowRoot);roots.push({r:el.shadowRoot,kind:'shadow',parent:i,host:path(el)});}
        if(el.localName==='iframe'){
          let d=null,access='unavailable';try{d=el.contentDocument;if(d?.documentElement)access='accessible';}catch(_){access='blocked';}
          const rec={parent:i,host:path(el),access,hasSrc:el.hasAttribute('src'),srcdoc:el.hasAttribute('srcdoc'),sandboxed:el.hasAttribute('sandbox'),sandboxSameOrigin:el.sandbox?.contains('allow-same-origin')||false};
          if(access==='accessible'&&!seen.has(d)&&roots.length<40){seen.add(d);rec.root=roots.length;roots.push({r:d,kind:'frame',parent:i,host:rec.host});}frameInfo.push(rec);
        }
      }
    }
    const selectors=[USER,ASSISTANT,'main,[role="main"]','article,[role="article"],[role="log"]','[data-testid*="turn" i],[data-testid*="message" i]','[data-role],[data-author],[data-message-role],[data-author-role]','[data-rail-chat-transcript]','[data-turn-key]','[data-user-message-bubble]','[data-chatgpt-assistant-response]','[data-final-response]','[data-response-body]','[aria-live],[aria-busy]','.markdown,[data-message-content]','iframe','canvas','form','[contenteditable="true"]',COMPLETE,STOP];
    const summaries=roots.map((entry,index)=>{
      const r=entry.r,doc=r.nodeType===9?r:r.ownerDocument;
      const counts=Object.fromEntries(selectors.map(sel=>[sel,r.querySelectorAll(sel).length]));
      const samples=[...r.querySelectorAll('[data-role],[data-author],[data-message-role],[data-author-role],[data-testid*="message" i],[data-testid*="turn" i],main,[role="main"],article,[role="log"],[aria-live],[aria-busy]')].slice(-36).map(path);
      const areas=[...r.querySelectorAll('main,[role="main"]')];if(!areas.length)areas.push(r.nodeType===9?r.body||r.documentElement:r);
      // Sample text-bearing elements without relying on known message classes. Keep only geometry and character counts.
      const candidates=[], selected=new Set();let inspected=0;
      for(const area of areas){const walker=doc.createTreeWalker(area,4);let t;while((t=walker.nextNode())){
        if(++inspected>18000||++totalTextNodes>60000){truncated=true;break;}
        const el=t.parentElement;if(!el||el.closest('script,style,noscript,svg,form,nav,aside,button,[role="button"],input,textarea,[contenteditable="true"],#cg-auto-next-panel'))continue;
        const len=(t.nodeValue||'').trim().length;if(!len||selected.has(el))continue;selected.add(el);
        let rect;try{if(!visible(el))continue;rect=el.getBoundingClientRect();}catch(_){continue;}
        const inView=rect.bottom>0&&rect.right>0&&rect.top<(doc.defaultView?.innerHeight||0)&&rect.left<(doc.defaultView?.innerWidth||0);
        candidates.push({el,len,inView});
      }if(inspected>18000||totalTextNodes>60000)break;}
      const chosen=new Set([...candidates.slice(-35),...candidates.filter(x=>x.inView).slice(-45),...candidates.slice().sort((a,b)=>b.len-a.len).slice(0,12)]);
      const textBlocks=[...chosen].map(x=>({chars:x.len,inView:x.inView,path:path(x.el)}));
      const controls=[...r.querySelectorAll(CONTROL)].filter(el=>{try{return visible(el);}catch(_){return false;}}).slice(-55).map(el=>({path:path(el),stop:isStop(el),send:el.matches(SEND),next:el.matches('#tm-chatgpt-next-button'),go:el.matches(GO),disabled:!!el.disabled||el.getAttribute('aria-disabled')==='true'}));
      const tree=[];let budget=110;function branch(el,depth){if(!el||el.nodeType!==1||budget--<=0)return null;const n={node:ref(el)};if(depth>0)n.children=[...el.children].slice(0,14).map(x=>branch(x,depth-1)).filter(Boolean);return n;}
      for(const area of areas.slice(0,3)){if(area.nodeType===1)tree.push(branch(area,4));else for(const el of [...area.children].slice(0,5))tree.push(branch(el,3));}
      return {index,kind:entry.kind,parent:entry.parent,host:entry.host||null,elementCount:r.querySelectorAll('*').length,counts,samples,textCandidates:candidates.length,textBlocks,controls,tree};
    });
    const hitGrid=[];
    for(const fx of [.25,.4,.55,.7,.85])for(const fy of [.18,.35,.52,.69,.86]){const x=Math.round(innerWidth*fx),y=Math.round(innerHeight*fy);hitGrid.push({x,y,paths:document.elementsFromPoint(x,y).slice(0,3).map(path)});}
    return {roots:summaries,frames:frameInfo,nodes,hitGrid,truncated,totalTextNodes};
  }
  function diagTakeProbe(stage){try{
    const probe=diagProbe();if(diagSnapshots.length>=3)diagSnapshots.shift();diagSnapshots.push({ms:Date.now()-diagBoot,stage,probe});
  }catch(e){diagFailure('structural-probe',e);}}
  function diagExport(){
    let s=null;try{s=snapshot();observe(s);}catch(e){diagFailure('export-snapshot',e);}
    let current=null;try{current=diagProbe();}catch(e){diagFailure('export-probe',e);}
    let editorCheck=null;try{const b=buttonEditor();editorCheck={ready:!!b.button,reason:b.reason||null,attachments:b.attachments??null,uploadPending:!!b.uploadPending};}catch(e){diagFailure('export-editor-check',e);}
    const state=s?diagState(s):diagLastState;
    return {version:'1.4.0',kind:'auto-next-extended-diagnostic',schema:1,environment:{navigation:performance.getEntriesByType('navigation')[0]?.type||null,visibility:document.visibilityState,viewport:[innerWidth,innerHeight],storageStatus,hasNext:!!document.querySelector('#tm-chatgpt-next-button'),hasTarget:!!findGoButton(),hasStatusSignal:root.hasAttribute('data-cg-tab-status-signal'),hasGo:!!document.getElementById('tm-chatgpt-go-button')},state,editorCheck,goSend:last.goSend||null,panel:panelDiagnostic(),eventsDropped:diagDropped,events:diagEvents.slice(),snapshots:diagSnapshots.slice(),current,limitations:'No message text, URL, input values, raw message IDs or cookies. Closed shadow roots and cross-origin frames cannot be inspected.'};
  }
  function diagDownload(){try{const report=diagExport();const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='chatgpt_auto_next_diagnostics_v1.4.0.json';root.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch(e){diagFailure('download',e);alert('Не удалось скачать журнал. Используй команду копирования расширенной диагностики.');}}

  const identityRefs=new Map();
  function identityRef(t) {
    if(!t) return null;
    if(t.identity==='attribute') return t.key;
    // No message text is stored. Use a fingerprint and visible role ordinal only as a fallback.
    const txt=textOf(t.el); if(!txt) return null;
    let h=2166136261; for(let i=0;i<txt.length;i++) h=Math.imul(h^txt.charCodeAt(i),16777619);
    const role=t.role, count=t.scope.getRootNode().querySelectorAll(role==='user'?USER:ASSISTANT).length;
    return count ? 'fingerprint:'+role+':'+count+':'+txt.length+':'+(h>>>0).toString(16):null;
  }
  function remember(t) {
    if(!t) return;
    const ref=identityRef(t); if(ref) identityRefs.set(t.key,ref);
    if(identityRefs.size>100) for(const k of identityRefs.keys()) { if(k!==baselineUser&&k!==baselineAnswer&&k!==targetUser&&k!==candidate&&k!==clickedUser&&k!==t.key) {identityRefs.delete(k); if(identityRefs.size<=80)break;} }
  }
  function persist() {
    if(pendingRestore&&phase==='restoring') return;
    try {
      const state={schema:1,route:phase==='off'?location.pathname:route,phase,remaining,sent,note,until:untilMode,limit:limitValue,fallbackPosition,
        target:identityRefs.get(targetUser)||null,baselineAnswer:identityRefs.get(baselineAnswer)||null};
      const raw=JSON.stringify(state);
      if(raw!==lastSaved){sessionStorage.setItem(STORAGE_KEY,raw);lastSaved=raw;}
      storageStatus='available';
    } catch (_) {storageStatus='unavailable';}
  }
  function restoreSettings() {
    let saved;
    try {saved=JSON.parse(sessionStorage.getItem(STORAGE_KEY)||'null');} catch (_) {storageStatus='unavailable';return;}
    if(!saved||saved.schema!==1||saved.route!==location.pathname) return;
    // Migrate old session data: a saved unlimited chain must never become finite.
    const savedActive=['waiting','tracking','confirm'].includes(saved.phase);
    untilMode=typeof saved.until==='boolean'?saved.until:(savedActive&&saved.remaining===null);
    remaining=untilMode?null:0;
    if(savedActive&&typeof saved.until==='boolean'&&saved.until!==(saved.remaining===null))
      diagRecord('mode-restored-conflict',{savedUntil:saved.until,savedRemaining:saved.remaining,resolvedMode:untilMode?'until-result':'count'});
    if(/^\d+$/.test(String(saved.limit))&&+saved.limit>=1&&+saved.limit<=20) limitValue=String(saved.limit);
    fallbackPosition=saved.fallbackPosition===true;
    // A new tab may inherit sessionStorage from its opener. Only resume on actual reload.
    if(performance.getEntriesByType('navigation')[0]?.type!=='reload') return;
    sent=Number.isSafeInteger(saved.sent)&&saved.sent>=0?saved.sent:0;
    if(saved.phase==='off'){note=typeof saved.note==='string'?saved.note:'Выключено';return;}
    // The click might already have reached the server; never repeat an uncertain send.
    if(saved.phase==='confirm'){note='Перезагрузка при неподтверждённой отправке; повтор заблокирован';return;}
    if(!['waiting','tracking'].includes(saved.phase))return;
    if(!untilMode&&!(Number.isInteger(saved.remaining)&&saved.remaining>=1&&saved.remaining<=20)){note='Некорректный сохранённый лимит; включи автомод вручную';return;}
    remaining=untilMode?null:saved.remaining;pendingRestore=saved;phase='restoring';note='Восстановление после обновления';
  }
  function restoreRun(s) {
    const saved=pendingRestore;
    if(!saved) return off('Нет сохранённого состояния');
    if(route!==location.pathname) return off('Переход в другой чат');
    // Wait for hydration instead of treating a missing message as a new one.
    if(!s.u){observation='Сообщения не распознаны; восстановление ожидает доступную переписку';return false;}
    pendingRestore=null;baselineUser=key(s.u);baselineUserTurn=s.u;baselineAnswer=key(s.a);
    targetUser=null;candidate=null;candidateText='';quietSince=0;sendAt=0;
    armedRun=s.signal?.kind==='running'?s.signal.run:'';consumedRun=s.signal?.kind==='done'?s.signal.run:'';
    if(saved.phase==='tracking'&&saved.target&&(saved.target===identityRef(s.u)||saved.target===s.u.railKey)){
      // Fresh four-second quiet check after reload; never reuse stale completion signals.
      track(s,saved.baselineAnswer&&saved.baselineAnswer===identityRef(s.a)?key(s.a):null);
      observation='Состояние запроса восстановлено';
    } else if(saved.phase==='waiting'&&s.busy&&(!s.complete||s.stream)){
      track(s,null); observation='Текущая генерация восстановлена';
    } else {
      phase='waiting';note='Ожидание нового запроса';observation='Настройки восстановлены; старый ответ не отправляется повторно';
    }
    return true;
  }
  function statusSignal() {
    try { const v=JSON.parse(root.getAttribute('data-cg-tab-status-signal')||'null'); return v?.version===1 && v.route===location.pathname ? v:null; } catch (_) { return null; }
  }
  function marked(t,attr,run) {
    if(!t||!run) return false;
    const selector='['+attr+']';
    return [t.el,t.scope,...t.scope.querySelectorAll(selector)].some(el=>el.getAttribute(attr)===run);
  }
  function bridgeReady(s) {
    const v=s.signal;
    if(!(v?.kind==='done' && v.run && v.run!==consumedRun && s.matching && !s.busy))return false;
    // The rail renderer may regress complete -> in_progress after a fresh done signal.
    // Preserve only an already observed terminal candidate of this exact run and turn.
    // A changed/missing body, new run, or active generation must still invalidate it.
    const rail=s.a?.source==='rail-transcript';
    const heldRail=rail && phase==='tracking' && v.run===armedRun && v.changed===true &&
      !!s.u?.messageKey && key(s.u)===targetUser && s.u.wrapper===s.a.wrapper &&
      !!s.a.finalBody && !!key(s.a) && key(s.a)!==baselineAnswer &&
      candidate===key(s.a) && !!candidateText && textOf(s.a.el)===candidateText;
    if(rail && (!s.a.finalBody||(!s.a.turnComplete&&!heldRail)))return false;
    const markedPair=(v.run===armedRun || key(s.u)!==baselineUser || phase==='tracking') && v.changed && marked(s.u,'data-cg-tab-user-run',v.run) && marked(s.a,'data-cg-tab-answer-run',v.run);
    // A fresh observed run plus an independently identified NEW answer following the tracked user.
    // Without this proof, changed:false is never treated as a completed answer.
    const modernFinal=rail && s.a.finalBody===true && (s.a.turnComplete===true || heldRail);
    const alternate=s.a && (modernFinal || s.a.scope.getRootNode()!==document || s.a.scope.matches('[data-role=assistant],[data-message-role=assistant],[data-author-role=assistant]'));
    const independent=alternate && phase==='tracking' && armedRun===v.run && !!targetUser && key(s.u)===targetUser && !!key(s.a) && key(s.a)!==baselineAnswer && !!textOf(s.a.el) && (modernFinal || key(s.a)!==runInitialAnswer || textOf(s.a.el)!==runInitialText);
    return !!(markedPair||independent);
  }
  const visible = el => !!el && !el.closest('[hidden],[aria-hidden="true"]') && el.getClientRects().length > 0 && el.ownerDocument.defaultView.getComputedStyle(el).visibility !== 'hidden' && el.ownerDocument.defaultView.getComputedStyle(el).display !== 'none';
  const textOf = el => (('value' in el ? el.value : el.innerText || el.textContent) || '').replace(/[\u200B-\u200D\uFEFF]/g,'').trim();
  function isStop(el) {
    if (!el) return false;
    if (el.matches(STOP)) return true;
    if (!el.closest(COMPOSER) && el.id !== 'composer-submit-button') return false;
    return ['aria-label','title','data-tooltip','data-state-label'].some(a => STOP_LABEL.test((el.getAttribute(a)||'').trim())) || STOP_LABEL.test((el.textContent||'').trim());
  }
  function stopButton() {
    const exact = [...document.querySelectorAll(STOP)].find(visible);
    if (exact) return exact;
    const candidates = new Set(document.querySelectorAll('#composer-submit-button'));
    for (const c of document.querySelectorAll(COMPOSER)) for (const el of c.querySelectorAll(CONTROL)) candidates.add(el);
    return [...candidates].find(el => visible(el) && isStop(el)) || null;
  }
  function roleOf(el) {
    return el.getAttribute('data-message-author-role') || el.getAttribute('data-turn') || el.getAttribute('data-turn-role') || el.getAttribute('data-role') || el.getAttribute('data-message-role') || el.getAttribute('data-author-role');
  }
  function roleFromHeading(el,role) {
    // Fallback only inside explicit conversation-turn containers, never arbitrary headings in answers.
    if (!el.matches('[data-testid^="conversation-turn-"]')) return false;
    const heading=[...el.querySelectorAll('h5.sr-only,h6.sr-only,[role="heading"].sr-only,h5.visually-hidden,h6.visually-hidden')].find(h=>h.closest('[data-testid^="conversation-turn-"]')===el);
    return !!heading && ROLE_HEADING[role].test((heading.textContent||'').trim());
  }
  // Inspect only DOM available to the current page; never circumvent cross-origin frame restrictions.
  function availableRoots() {
    const roots=[document], frames=[]; let inaccessible=0;
    for(let i=0;i<roots.length && roots.length<50;i++) {
      for(const el of roots[i].querySelectorAll('*')) {
        if(roots.length>=50)break;
        if(el.id==='cg-auto-next-panel')continue;
        if(el.shadowRoot) roots.push(el.shadowRoot);
        if(el.localName==='iframe' && visible(el)) {
          try {const d=el.contentDocument;if(d?.documentElement){roots.push(d);frames.push(d);}else inaccessible++;}catch(_){inaccessible++;}
        }
      }
    }
    return {roots,frames,inaccessible};
  }
  function selectSource() {
    // Do not mix messages from unrelated documents, frames or shadow trees.
    const primary=turnPair(document);
    if(primary.rail){sourceRoot=document;sourceInfo={kind:'document',pairs:primary.u&&primary.a&&follows(primary.a,primary.u)?1:0,rail:true};return primary;}
    if(primary.u&&primary.a&&follows(primary.a,primary.u)) {sourceRoot=document;sourceInfo={kind:'document',pairs:1,accessibleFrames:null,inaccessibleFrames:null};return primary;}
    // A document with a current user but no answer may be streaming; prefer it unless
    // a different unambiguous root contains the complete conversation.
    const {roots,frames,inaccessible}=availableRoots();
    const matches=roots.map(r=>({r,...turnPair(r)})).filter(x=>x.u&&x.a&&follows(x.a,x.u));
    sourceInfo={kind:matches.length===1?(matches[0].r===document?'document':matches[0].r.nodeType===9?'frame':'shadow'):'unresolved',pairs:matches.length,accessibleFrames:frames.length,inaccessibleFrames:inaccessible};
    if(matches.length===1){sourceRoot=matches[0].r;return matches[0];}
    if(matches.length>1){sourceRoot=document;return {u:null,a:null};}
    const singles=roots.map(r=>({r,...turnPair(r)})).filter(x=>x.u);
    if(singles.length===1){sourceRoot=singles[0].r;return singles[0];}
    sourceRoot=document;return {u:null,a:null};
  }
  // Rail responses can include final text, interim cards and auxiliary responses in the same turn.
  // Resolve a pair as a unit. Never pick the last assistant globally, nor infer a new request
  // from the changing mount order of old turns. Geometry reflects the virtualized visual order.
  function railPair(r) {
    let rails=[...r.querySelectorAll('[data-rail-chat-transcript]')].filter(el=>!el.closest('[hidden],[aria-hidden="true"]'));
    if(!rails.length) rails=[...r.querySelectorAll('[data-chatgpt-conversation-selection-target]')].filter(el=>!el.closest('[hidden],[aria-hidden="true"]')&&el.querySelector('[data-turn-key]'));
    if(!rails.length)return null;
    if(rails.length!==1)return {rail:true,u:null,a:null};
    const rail=rails[0];
    const wraps=[...rail.querySelectorAll('[data-turn-key]')].filter(w=>!w.parentElement?.closest('[data-turn-key]')&&!w.closest('[hidden],[aria-hidden="true"]'));
    // Some virtualized turns have a zero-sized content wrapper; preserve DOM order in a tie.
    const ranked=wraps.map((w,i)=>({w,i,y:(w.closest('[data-virtualized-turn]')||w).getBoundingClientRect().top})).sort((a,b)=>a.y-b.y||a.i-b.i);
    // During tracking, search ALL mounted turns for the exact target, not just the
    // geometrically last turn. A recent explicit send still needs latest-turn detection.
    const own=(w,sel)=>[...w.querySelectorAll(sel)].filter(e=>e.closest('[data-turn-key]')===w&&!e.closest('[hidden],[aria-hidden="true"]'));
    function userOf(w) {
      const users=own(w,'[data-user-message-bubble]');
      if(users.length!==1)return null;
      const user=users[0], raw=w.getAttribute('data-turn-key');
      const railKey=raw?'rail:user:'+raw:null;
      const anchor=user.closest('[data-chatgpt-search-message-ids]');
      const msg=anchor&&w.contains(anchor)?anchor.getAttribute('data-chatgpt-search-message-ids'):null;
      const unit=user.closest('[data-content-search-unit-key]');
      const unitId=unit&&w.contains(unit)?unit.getAttribute('data-content-search-unit-key'):null;
      const messageKey=msg?'rail-user-message:'+msg:unitId?'rail-user-unit:'+unitId:null;
      const uid=messageKey||railKey;
      const state=w.querySelector('[data-talvt-turn-state]')?.getAttribute('data-talvt-turn-state')||'';
      const turnState=/^[a-zA-Z][a-zA-Z_-]{0,40}$/.test(state)?state:null;
      return {role:'user',el:user,scope:user,key:uid||localKey(user),identity:uid?'attribute':'node',source:'rail-transcript',railKey,messageKey,wrapper:w,turnState};
    }
    const v=statusSignal();
    const wanted=route===location.pathname&&phase==='tracking'&&(!sendAt||Date.now()-sendAt>=15000)&&(!armedRun||!v?.run||v.run===armedRun)?targetUser:null;
    const matches=wanted?ranked.map(x=>userOf(x.w)).filter(u=>u&&(u.key===wanted||(u.messageKey&&u.messageKey===trackedUser?.messageKey)||(u.scope===trackedUser?.scope&&u.scope.isConnected))):[];
    // An ambiguous identity must not be used to send a request.
    if(matches.length>1)return {rail:true,u:null,a:null};
    const latest=ranked.filter(x=>own(x.w,'[data-user-message-bubble]').length).at(-1);
    const u=matches[0]||(latest?userOf(latest.w):null);
    if(!u)return {rail:true,u:null,a:null};
    const w=u.wrapper, start=ranked.findIndex(x=>x.w===w);
    // New renderer can split user and assistant into separate virtualized wrappers.
    // Associate only subsequent wrappers until the next user (never cross requests).
    const segment=[w];
    for(let i=start+1;i<ranked.length;i++) {
      if(own(ranked[i].w,'[data-user-message-bubble]').length)break;
      const prev=segment.at(-1).closest('[data-virtualized-turn]')||segment.at(-1);
      const next=ranked[i].w.closest('[data-virtualized-turn]')||ranked[i].w;
      if(prev.nextElementSibling!==next)break;
      segment.push(ranked[i].w);
    }
    const answers=segment.flatMap(x=>own(x,'[data-chatgpt-assistant-response],[data-final-response]').filter(e=>!e.parentElement?.closest('[data-chatgpt-assistant-response],[data-final-response]')||!x.contains(e.parentElement.closest('[data-chatgpt-assistant-response],[data-final-response]'))));
    const el=answers.at(-1);if(!el)return {rail:true,u,a:null};
    const answerWrap=el.closest('[data-turn-key]');
    const body=el.querySelector('[data-response-body]')||el.querySelector('[data-dil-response]');
    const finalBody=!!body&&el.hasAttribute('data-final-response')&&el.getAttribute('data-final-response')!=='false';
    const raw=answerWrap?.getAttribute('data-turn-key');
    const aid=raw?'rail:assistant:'+raw:null;
    const answerState=answerWrap?.querySelector('[data-talvt-turn-state]')?.getAttribute('data-talvt-turn-state');
    const a={role:'assistant',el:body||el,scope:el,key:aid||localKey(el),identity:aid?'attribute':'node',source:'rail-transcript',railKey:aid,wrapper:w,answerWrap,finalBody,turnComplete:answerState==='complete'&&(answerWrap===w||!u.turnState||u.turnState==='complete'),responseCount:answers.length};
    return {rail:true,u,a};
  }
  function recoverTrackedRail(s,now) {
    const v=s.signal;
    if(phase!=='tracking'||trackedUser?.source!=='rail-transcript'||route!==location.pathname||s.busy||v?.kind!=='done'||!v.run||v.run!==armedRun||v.run===consumedRun||(sendAt&&now-sendAt<15000))return false;
    const visibility=document.visibilityState;
    if(recoveryRun!==v.run){recoveryRun=v.run;recoveryAttempts=0;recoveryAt=0;recoveryVisibility=visibility;}
    // A hidden tab may defer mounting the transcript. Never exhaust a run's
    // recovery budget permanently; retry slowly after the first three attempts.
    // Returning to the tab gives the same tracked run a fresh fast window.
    if(recoveryVisibility!==visibility){
      if(visibility==='visible'){recoveryAttempts=0;recoveryAt=0;}
      recoveryVisibility=visibility;
    }
    const delay=recoveryAttempts>=3?RECOVERY_BACKOFF_MS:RECOVERY_FAST_MS;
    if(recoveryAt&&now-recoveryAt<delay){
      observation=recoveryAttempts>=3?'Ответ завершён; ожидается загрузка нужного хода (повтор через '+Math.ceil((delay-(now-recoveryAt))/1000)+' с)':'Восстановление отслеживаемого ответа';
      return false;
    }
    let rails=[...sourceRoot.querySelectorAll('[data-rail-chat-transcript]')].filter(el=>!el.closest('[hidden],[aria-hidden="true"]'));
    if(!rails.length) rails=[...sourceRoot.querySelectorAll('[data-chatgpt-conversation-selection-target]')].filter(el=>!el.closest('[hidden],[aria-hidden="true"]')&&el.querySelector('[data-turn-key]'));
    const host=rails.length===1?rails[0].closest('.thread-scroll-container,[data-app-action-timeline-scroll]'):null;
    recoveryAt=now;recoveryAttempts++;
    const log={attempt:recoveryAttempts,run:diagAlias(v.run),visibility};
    if(!host){diagRecord('rail-recovery',{...log,action:'no-scroll-host'});return false;}
    // Prefer the actual application's scroll-to-bottom control (observed in the
    // user's diagnostic). Only search in this transcript's own layout; never
    // click arbitrary buttons, fake read markers, steal focus, or send a request.
    const layout=host.closest('[class~="group/thread-scroll-layout"]');
    const controls=layout?[...layout.querySelectorAll('button[class~="group/scroll-to-bottom"]')].filter(e=>e.closest('[class~="group/thread-scroll-layout"]')===layout&&visible(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'):[];
    const before={top:Math.round(host.scrollTop),height:host.scrollHeight,client:host.clientHeight};
    let action='no-scroll-method';
    try {
      // Alternate native recovery and direct scroll when the first strategy
      // does not cause the virtualizer to mount the tracked turn.
      if(controls.length===1&&recoveryAttempts%2===1){controls[0].click();action='native-scroll-to-bottom';}
      else if(typeof host.scrollTo==='function'){host.scrollTo({top:host.scrollHeight,behavior:'instant'});action='scroll-to-end';}
      else {host.scrollTop=host.scrollHeight;action='scroll-top';}
    } catch(e){diagFailure('rail-recovery',e);action='scroll-error';}
    diagRecord('rail-recovery',{...log,action,nativeControls:controls.length,before,afterTop:Math.round(host.scrollTop)});
    observation='Восстановление отслеживаемого ответа';return true;
  }
  const turnPair=r=>railPair(r)||(r.querySelector(MODERN_USER+','+MODERN_ASSISTANT)?{rail:true,u:null,a:null}:({u:turn(USER,r),a:turn(ASSISTANT,r)}));
  function turn(sel, searchRoot=document) {
    const role=sel===USER?'user':'assistant', opposite=role==='user'?ASSISTANT:USER;
    const els=[...searchRoot.querySelectorAll(sel+',[data-testid^="conversation-turn-"]')].filter(el=>el.localName!=='time'&&!el.closest('[hidden],[aria-hidden="true"],form,nav,aside,button,[role="button"],input,textarea,[contenteditable="true"]') && (el.matches(sel)||roleFromHeading(el,role)) && (el.matches('[data-message-author-role],[data-turn],[data-turn-role],[data-testid^="conversation-turn-"]') || visible(el)));
    const el=els.at(-1); if(!el) return null;
    // In this renderer a single virtualized turn contains BOTH roles. Do not use that
    // shared wrapper as the scope of either role, or follows()/stop-phrase checks fail.
    if(el.matches(role==='user'?MODERN_USER:MODERN_ASSISTANT)) {
      const turnKey=el.closest('[data-turn-key]')?.getAttribute('data-turn-key');
      const body=role==='assistant'?(el.querySelector('[data-response-body]')||el):el;
      const id=turnKey||el.getAttribute('data-content-search-unit-key');
      return {role,el:body,scope:el,key:id?'rail:'+role+':'+id:localKey(el),identity:id?'attribute':'node',source:'rail-transcript'};
    }
    // A turn action bar can be a sibling of the message. Use its nearest role-safe wrapper.
    let scope=el;
    for(let p=el;p && p!==el.ownerDocument.body;p=p.parentElement) {
      if(!p.matches(TURN_WRAP)) continue;
      if(p.matches(opposite)||p.querySelector(opposite)) break;
      scope=p;
      if(roleOf(p)===role && !p.hasAttribute('data-message-author-role')) break;
      if(p.matches('[data-testid^="conversation-turn-"],article')) break;
    }
    const message=el.matches('[data-message-author-role]')?el:[...scope.querySelectorAll('[data-message-author-role="'+role+'"]')].at(-1)||null;
    const tid=scope.getAttribute('data-testid');
    const id=scope.getAttribute('data-turn-id')||scope.getAttribute('data-turn-id-container')||message?.getAttribute('data-message-id')||el.getAttribute('data-message-id')||(tid?.startsWith('conversation-turn-')?tid:null);
    const body=message||el.querySelector(bodySelector)||scope.querySelector(bodySelector)||el;
    return {role,el:body,scope,key:id?'id:'+role+':'+id:localKey(scope),identity:id?'attribute':'node',source:roleOf(el)?'role-attribute':'turn-heading'};
  }
  const key = t => t?.key || null;
  const ordered = (a,u) => !!(a && u && a!==u && a.getRootNode()===u.getRootNode() && !a.contains(u) && !u.contains(a) && (u.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING));
  const follows = (a,u) => (a?.wrapper||u?.wrapper)?!!(a?.wrapper&&u?.wrapper&&a.wrapper===u.wrapper&&ordered(a.scope,u.scope)):!!(a && u && (ordered(a.scope,u.scope) || (a.el.matches('[data-message-author-role=assistant]') && u.el.matches('[data-message-author-role=user]') && ordered(a.el,u.el)) || (a.el.matches('[data-message-author-role=user]') && u.el.matches('[data-message-author-role=user]') && ordered(a.el,u.el))));
  function ready(a) {
    if(!a) return false;
    if(a.source==='rail-transcript'&&a.wrapper&&(!a.finalBody||!a.turnComplete))return false;
    if([...a.scope.querySelectorAll(COMPLETE)].some(visible)) return true;
    // Localized turn action controls, but never Copy buttons inside code/content blocks.
    return [...a.scope.querySelectorAll(CONTROL)].some(el=>visible(el)&&!el.closest('pre,code,.markdown,[data-message-content]')&&(!a.el.contains(el)||a.el===a.scope)&&['aria-label','title','data-tooltip'].some(attr=>COMPLETE_LABEL.test((el.getAttribute(attr)||'').trim())));
  }
  const streaming = a => !!a && (a.scope.matches(STREAM) || !!a.scope.querySelector(STREAM));
  const currentChat = path => path.match(/\/c\/([^/]+)/)?.[1] || null;
  function snapshot() {
    const {u,a} = selectSource(), stop = stopButton();
    remember(u); remember(a);
    const matching = follows(a,u), stream=streaming(a), signal=statusSignal();
    const busy=!!stop || stream || signal?.kind==='running';
    // Modern rail: completion controls may not be mounted even when the turn is
    // explicitly complete (observed in the v1.3.14 diagnostic). Require the
    // tracked user's own terminal response body and a stable message identity.
    const railComplete=matching && !busy && phase==='tracking' &&
      u?.source==='rail-transcript' && a?.source==='rail-transcript' &&
      !!(u.messageKey||u.railKey) && key(u)===targetUser && u.wrapper===a.wrapper &&
      a.turnComplete===true && a.finalBody===true && !!textOf(a.el) &&
      !!key(a) && key(a)!==baselineAnswer;
    return {u,a,signal,busy,stop:!!stop,stream,matching, complete:matching && (ready(a)||railComplete), railComplete:!!railComplete, error:matching && (a.scope.matches(ERROR)||[...a.scope.querySelectorAll(ERROR)].some(visible))};
  }
  function turnDiagnostic(t) {
    return t?{present:true,identity:t.identity,source:t.source,scopeTag:t.scope.tagName,bodyTag:t.el.tagName,scopeHasRole:!!roleOf(t.scope),hasTurnId:t.scope.hasAttribute('data-turn-id')||t.scope.hasAttribute('data-turn-id-container'),hasMessageId:t.el.hasAttribute('data-message-id'),turnActions:t.scope.querySelectorAll(COMPLETE).length,hasText:!!textOf(t.el)}:{present:false};
  }
  function observe(s) {
    last={busy:s.busy,stop:s.stop,stream:s.stream,matching:s.matching,complete:s.complete,error:s.error,user:turnDiagnostic(s.u),assistant:turnDiagnostic(s.a),sourceInfo,userMatches:sourceRoot.querySelectorAll(USER).length,assistantMatches:sourceRoot.querySelectorAll(ASSISTANT).length,turnContainers:document.querySelectorAll('[data-testid^="conversation-turn-"]').length,newUser:!!key(s.u)&&key(s.u)!==baselineUser,newAnswer:!!key(s.a)&&key(s.a)!==baselineAnswer,recentSend:!!sendAt&&Date.now()-sendAt<15000,sharedSignal:s.signal,sharedReady:bridgeReady(s),goSend:(()=>{try{return JSON.parse(root.getAttribute('data-cg-go-send-diagnostic')||'null');}catch(_){return null;}})()};
  }
  function buttonEditor() {
    const button = findGoButton(), form = button?.closest('form');
    if (!visible(button) || !form || button.disabled || button.getAttribute('aria-disabled') === 'true' || button.dataset.busy === 'true') return {reason:'Кнопка «го» недоступна'};
    let editor;
    for (const selector of EDITORS) {
      editor = [...form.querySelectorAll(selector)].filter(visible).at(-1);
      if (editor) break;
    }
    if (!editor) return {reason:'Не найден редактор'};
    if (textOf(editor) || editor.querySelector('img,video,[contenteditable="false"]')) return {reason:'В редакторе есть черновик'};
    // The user explicitly wants queued attachments sent together with go.
    // Do not remove them, and never bypass a disabled native send control in go.
    const attachmentAreas=[...form.querySelectorAll('[data-composer-attachments],'+ATTACH)].filter(visible);
    const attachmentTiles=[...form.querySelectorAll('[class*="group/composer-attachment"]')].filter(visible);
    const attachments=attachmentTiles.length||attachmentAreas.length;
    const pendingSelector='[aria-busy="true"],[role="progressbar"],progress,[data-uploading="true"]';
    const uploadPending=attachmentAreas.some(e=>e.matches(pendingSelector)||[...e.querySelectorAll(pendingSelector)].some(visible))||(!attachments&&[...form.querySelectorAll('input[type="file"]')].some(e=>e.files?.length));
    if(uploadPending)return {reason:'Ожидание загрузки вложения',uploadPending:true,attachments};
    return {button,editor,attachments,uploadPending:false};
  }
  function off(reason) { diagRecord('off',{reason,previousPhase:phase,mode:untilMode?'until-result':'count',remaining,sent}); pendingRestore=null; creation=null; routePending=null; phase='off'; remaining=untilMode?null:0; note=reason; candidate=null; quietSince=0; renderPanel(); }
  function setBaseline(s) {
    baselineUser=key(s.u); baselineUserTurn=s.u; baselineAnswer=key(s.a);
  }
  // Capture the actual pre-send turn, not the turn that happens to be mounted
  // after a delayed go handler has started. A click on go alone is
  // not proof of submission: it can spend time preparing the editor.
  function recordSendIntent(kind) {
    const now=Date.now();
    if(phase==='waiting' && (!sendAt || now-sendAt>=15000)) {
      const s=snapshot();
      if(s.u && !s.busy) setBaseline(s);
      if(!currentChat(route)&&route===location.pathname&&!s.u&&!baselineUser&&!s.busy) {
        creation={startedAt:now,user:null};routePending=null;
        diagRecord('creation-send',{kind});
      }
      diagRecord('send-baseline',{kind,user:diagAlias(baselineUser),assistant:diagAlias(baselineAnswer),busy:s.busy});
    }
    if(phase!=='off') {
      if(creation?.user&&phase!=='waiting'){creation=null;routePending=null;}
      sendAt=now;schedule();
    }
  }
  function track(s, oldAnswer = null) {
    recoveryRun='';recoveryAttempts=0;recoveryAt=0;recoveryVisibility='';
    targetUser=key(s.u); trackedUser=s.u; baselineAnswer=oldAnswer; armedRun=s.signal?.kind==='running'?s.signal.run:''; runInitialAnswer=key(s.a);runInitialText=s.a?textOf(s.a.el):''; phase='tracking'; note='Ожидание завершения ответа';
    candidate=null; candidateText=''; quietSince=0;
  }
  function arm(n) {
    if (n!==null && (!Number.isInteger(n) || n<1 || n>20)) return false;
    if (!findGoButton()) { alert('Не найдена совместимая кнопка «го». Обнови модуль «го» вместе с авто-next.'); return false; }
    const s=snapshot(); untilMode=n===null; if(n!==null) limitValue=String(n); route=location.pathname; remaining=n; sent=0; sendAt=0; creation=null; routePending=null;
    armedRun=s.signal?.kind==='running'?s.signal.run:''; consumedRun=s.signal?.kind==='done'?s.signal.run:'';
    baselineUser=key(s.u); baselineAnswer=key(s.a); baselineUserTurn=s.u; targetUser=null; candidate=null; quietSince=0; observation='Ожидание нового пользовательского сообщения';
    phase='waiting'; note='Ожидание нового запроса';
    if (s.busy && key(s.u) && (!s.complete||s.stream)) track(s,null);
    observe(s);
    diagRecord('arm',{mode:n===null?'until-result':'count',limit:n});diagStateChanged(s,'arm');
    renderPanel();
    return true;
  }
  function sameCreationUser(u) {
    const saved=creation?.user;
    if(!saved||!u)return false;
    // Identity plus continuity of the mounted message; never text equality.
    return (saved.scope===u.scope&&u.scope.isConnected) ||
      (!!saved.messageKey&&saved.messageKey===u.messageKey) ||
      (saved.identity==='attribute'&&u.identity==='attribute'&&saved.key===u.key);
  }
  function checkRoute(s,now) {
    const next=location.pathname, from=currentChat(route), to=currentChat(next);
    // Capture the first user even if the URL assignment and DOM mount occur
    // in different scans. A native send in an empty chat is required.
    if(creation&&!creation.user&&s.u&&s.busy&&now-creation.startedAt<15000)
      creation.user=s.u;
    if(route===next) {routePending=null;if(creation&&!creation.user&&now-creation.startedAt>=15000)creation=null;return true;}
    if(from&&from===to) {route=next;routePending=null;return true;}
    // No exception for an established chat, a later iteration, or restore.
    if(!creation||!['waiting','tracking'].includes(phase)) {
      off('Переход в другой чат');return false;
    }
    if(!routePending) {
      routePending={path:next,since:now,started:now};
      diagRecord('creation-route-pending',{fromChat:!!from,toChat:!!to,user:diagAlias(key(s.u))});
    } else if(routePending.path!==next) {
      routePending.path=next;routePending.since=now;
    }
    const continuous=sameCreationUser(s.u)&&(!targetUser||key(s.u)===targetUser||s.u.messageKey===trackedUser?.messageKey&&!!s.u.messageKey);
    // Until the assignment settles, do not evaluate a completion or send.
    // A temporary route without a chat ID is not a destination to adopt.
    if(to&&continuous&&s.busy&&now-routePending.since>=ROUTE_SETTLE_MS) {
      route=next;routePending=null;creation.user=s.u;
      // The status indicator may allocate a new run token for the new URL.
      // Reset only the route-scoped signal, not the tracked request or budget.
      armedRun=s.signal?.kind==='running'?s.signal.run:'';
      candidate=null;quietSince=0;
      diagRecord('creation-route-adopted',{fromChat:!!from,user:diagAlias(key(s.u)),run:diagAlias(armedRun)});
      return true;
    }
    if(now-routePending.started>=ROUTE_PROOF_MS || (s.u&&creation.user&&!continuous)) {
      off('Переход в другой чат: создание не подтверждено');return false;
    }
    observation='Уточнение адреса создаваемого чата';return false;
  }
  function scan() {
    timer=null;
    if (phase==='off') return;
    const now=Date.now(), s=snapshot();
    diagStateChanged(s,'before-scan');
    if(phase==='restoring'&&!restoreRun(s)){diagStateChanged(s,'restore-wait');return;}
    observe(s);
    if(!checkRoute(s,now))return;
    if (s.error) return off('Обнаружена ошибка ответа');
    if(s.signal?.kind==='stopped' && s.signal.run && s.signal.run!==consumedRun && (phase==='tracking'||s.signal.run===armedRun)) return off('Генерация остановлена вручную');
    if (phase==='confirm') {
      if (key(s.u) && key(s.u)!==clickedUser) {
        if(s.u.source==='rail-transcript'&&clickedTurn?.source==='rail-transcript'){
          const oldStillMounted=clickedTurn.wrapper?.isConnected;
          const later=!oldStillMounted||s.u.wrapper.getBoundingClientRect().top>=clickedTurn.wrapper.getBoundingClientRect().top;
          if(!sendAt||sendAt<deadline-CONFIRM_MS||!later){if(now>=deadline)return off('Отправка «го» не подтверждена; повтор заблокирован');return;}
        }
        if (!isGoCommand(textOf(s.u.el))) return off('После «го» появился другой запрос');
        sent++; if(!untilMode)remaining--; diagRecord('next-confirmed',{sent,remaining,mode:untilMode?'until-result':'count'}); if (!untilMode && remaining===0) return off('Лимит авто-next выполнен');
        baselineUser=key(s.u); track(s, candidate); return;
      }
      if (now>=deadline) return off('Отправка «го» не подтверждена; повтор заблокирован');
      return;
    }
    if (phase==='waiting') {
      const recentSend=!!sendAt && now-sendAt<15000;
      // The transcript is virtualized and may populate several seconds after F5.
      // History loaded while idle is a baseline, not a new request.
      if(!baselineUser && s.u && !s.busy && !recentSend) {
        setBaseline(s);diagRecord('baseline-hydrated',{user:diagAlias(baselineUser),assistant:diagAlias(baselineAnswer)});
        observation='История загружена; ожидание нового запроса';return;
      }
      const newUser=!!key(s.u)&&key(s.u)!==baselineUser;
      // A send/active generation is sufficient. If the browser missed the whole stream,
      // accept only a demonstrably appended turn after the baseline in the same chat.
      // In the virtualized rail, mounted old history can look like an appended
      // completed turn. It cannot establish a new request without a send/run signal.
      const appended=s.u?.source!=='rail-transcript' && baselineUserTurn?.source!=='rail-transcript' && !!baselineUserTurn?.scope.isConnected && follows(s.u,baselineUserTurn) && s.matching && s.complete && key(s.a)!==baselineAnswer;
      if ((newUser && (s.busy || recentSend || appended || bridgeReady(s))) || (s.signal?.run===armedRun && bridgeReady(s))) {
        track(s, baselineAnswer); baselineUser=key(s.u); baselineUserTurn=s.u; sendAt=0; observation='Новый запрос распознан';
      } else {
        if(s.u && !s.busy && !recentSend && (newUser || key(s.a)!==baselineAnswer)) {
          setBaseline(s);diagRecord('baseline-idle-refresh',{user:diagAlias(baselineUser),assistant:diagAlias(baselineAnswer)});
        }
        observation=!s.u?(sourceInfo.inaccessibleFrames?'Сообщения не распознаны; есть недоступный iframe':'Не найдено пользовательское сообщение'):!newUser?'Новый запрос ещё не распознан':'Ожидание признака отправки или генерации';
        return;
      }
    }
    if (phase!=='tracking') return;
    // Never bind a different generation to an old target just because it remains mounted.
    if(armedRun&&s.signal?.run&&s.signal.run!==armedRun&&['running','done'].includes(s.signal.kind))return off('Изменился отслеживаемый запуск генерации');
    if(s.signal?.kind==='running' && s.signal.run && key(s.u)===targetUser) armedRun=s.signal.run;
    if (!s.u) {
      observation='Сообщение временно не отображается; ожидание восстановления';candidate=null;quietSince=0;recoverTrackedRail(s,now);return;
    }
    if (key(s.u)!==targetUser) {
      // A different mounted rail turn is not proof of a new submission. Rebind only
      // with a stable message identity (or the same live user element), never identical text alone.
      if(s.u.source==='rail-transcript'&&trackedUser?.source==='rail-transcript') {
        const same=(s.u.messageKey&&s.u.messageKey===trackedUser.messageKey)||(s.u.scope===trackedUser.scope&&s.u.scope.isConnected);
        if(same){diagRecord('rail-rebind',{from:diagAlias(targetUser),to:diagAlias(key(s.u))});targetUser=key(s.u);trackedUser=s.u;baselineUser=targetUser;candidate=null;quietSince=0;}
        else if(!sendAt||now-sendAt>=15000){observation='Изменился видимый ход; ожидание отслеживаемого сообщения';candidate=null;quietSince=0;recoverTrackedRail(s,now);return;}
        else return off('Изменился пользовательский запрос');
      } else return off('Изменился пользовательский запрос');
    } else trackedUser=s.u;
    if(s.signal?.kind==='running'&&s.signal.run)armedRun=s.signal.run;
    const sharedDone=bridgeReady(s);
    if (s.busy || (!s.complete && !sharedDone) || !key(s.a) || (key(s.a)===baselineAnswer && !sharedDone)) { observation=s.busy?'Генерация продолжается':!s.matching?'Не найден ответ после нового запроса':!s.complete?'Не найден признак завершения ответа':'Ожидание нового ответа'; candidate=null; quietSince=0; if(!s.busy&&(!s.a||!s.a.finalBody)&&s.u?.source==='rail-transcript')recoverTrackedRail(s,now); return; }
    // Require native finished-turn controls, explicit rail completion or a fresh matched status signal.
    // A matched terminal response can stop immediately; no quiet window is required.
    if(stopForMarker(s,'terminal'))return;
    if(!terminalMarker(s.a.el).readable){observation='Финальный текст пока не найден';candidate=null;quietSince=0;return;}
    const responseText=textOf(s.a.el);
    if(!responseText){observation='Текст нового ответа пока не найден'; candidate=null; quietSince=0; return;}
    observation=sharedDone?'Проверка стабильности: сигнал статуса вкладки':s.railComplete?'Проверка стабильности: завершённый ход rail':'Проверка стабильности завершённого ответа';
    if (candidate!==key(s.a) || candidateText!==responseText) { candidate=key(s.a); candidateText=responseText; quietSince=now; return; }
    if (now-quietSince<(s.a?.source==='rail-transcript'?RAIL_QUIET_MS:QUIET_MS)) return;
    // The initial URL-assignment exception ends before any subsequent send.
    creation=null;routePending=null;
    // Re-read the tracked answer just before dispatch. A changed body/run is
    // never allowed to inherit the quiet window of the previous snapshot.
    const fresh=snapshot(), freshDone=bridgeReady(fresh);
    if(fresh.busy||!fresh.matching||(!fresh.complete&&!freshDone)||key(fresh.u)!==targetUser||key(fresh.a)!==key(s.a)||(armedRun&&fresh.signal?.run&&fresh.signal.run!==armedRun)){
      candidate=null;quietSince=0;observation='Ответ изменился перед отправкой';return;
    }
    if(stopForMarker(fresh,'pre-dispatch'))return;
    if(!terminalMarker(fresh.a.el).readable||textOf(fresh.a.el)!==responseText){candidate=null;quietSince=0;observation='Финальный текст изменился перед отправкой';return;}
    const b=buttonEditor(); if(b.uploadPending){observation=b.reason;return;} if (b.reason) return off(b.reason+'; автоматизация остановлена');
    if (!untilMode && remaining===0) return off('Лимит выполнен');
    // Lock before dispatch. No automatic retry even if the underlying script fails.
    if(s.signal?.kind==='done') consumedRun=s.signal.run;
    pendingGo=null; clickedUser=targetUser; clickedTurn=s.u; phase='confirm'; deadline=now+CONFIRM_MS; note='Проверка отправки «го»';
    // Persist the in-flight lock synchronously BEFORE triggering the existing handler.
    persist();
    diagRecord('next-dispatch',{mode:untilMode?'until-result':'count',remaining,quietMs:now-quietSince,attachments:b.attachments??0});
    try { b.button.click();diagRecord('next-click-returned'); } catch (e) {diagFailure('next-click',e); off('Ошибка клика «го»; повтор заблокирован'); }
  }
  function schedule() { if (phase!=='off' && timer===null) timer=setTimeout(()=>{try {scan();} catch(e){diagFailure('scan',e);throw e;} finally {try{renderPanel();}catch(e){diagFailure('render',e);throw e;}}},100); }
  document.addEventListener('click', e=>{
    if (phase==='off' || !(e.target instanceof Element)) return;
    const link=e.target.closest('a[href]');
    if(creation&&e.isTrusted&&link&&!link.hasAttribute('download')&&(!link.target||link.target==='_self')&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey) {
      try {
        const dest=new URL(link.href,location.href);
        if(dest.origin===location.origin&&dest.pathname!==location.pathname&&currentChat(dest.pathname)!==currentChat(location.pathname)) {
          off('Переход в другой чат');return;
        }
      } catch (_) {}
    }
    const el=e.target.closest(CONTROL);
    if(el&&(isStop(el)||el.matches(SEND+','+GO)))diagRecord('control-click',{kind:isStop(el)?'stop':el.matches(GO)?'go':'send',trusted:e.isTrusted});
    if (isStop(el)) off('Генерация остановлена вручную');
    else if (el?.matches(SEND)) {recordSendIntent('send-button');}
    else if (e.isTrusted && el?.matches(GO)) {
      // Manual continuation during an idle reload supersedes the old restore
      // target, not the selected mode/budget. Actual send is still tracked.
      if (phase==='restoring') {
        const s=snapshot();
        if(s.busy){diagRecord('restore-continuation-busy');schedule();return;}
        pendingRestore=null;phase='waiting';note='Ожидание нового запроса';
        setBaseline(s);targetUser=null;trackedUser=null;candidate=null;candidateText='';quietSince=0;sendAt=0;
        armedRun='';consumedRun=s.signal?.kind==='done'?s.signal.run:'';
        observation='Ручное продолжение после обновления';
        diagRecord('restore-continuation',{mode:untilMode?'until-result':'count',remaining,sent,user:diagAlias(baselineUser)});
        renderPanel();
      }
      if (phase==='tracking' && el.matches(GO)) {
        const s=snapshot();
        if(!s.busy){
          // The trusted manual click takes precedence over any pending automatic click.
          // Preserve the selected mode/budget; the native send event must establish the next run.
          if(s.signal?.kind==='done')consumedRun=s.signal.run;
          setBaseline(s);targetUser=null;trackedUser=null;candidate=null;candidateText='';quietSince=0;sendAt=0;armedRun='';
          phase='waiting';note='Ожидание нового запроса';observation='Ручной «го»; автомод сохранён';
          diagRecord('manual-next-preserved',{mode:untilMode?'until-result':'count',remaining,sent});renderPanel();
        }
      }
      if (phase==='waiting') {
        const s=snapshot();if(s.u&&!s.busy&&(!sendAt||Date.now()-sendAt>=15000))setBaseline(s);
        diagRecord('continuation-intent',{kind:'go',user:diagAlias(baselineUser)});schedule();
      }
      else off('Ручной клик по кнопке продолжения');
    }
  },true);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && phase!=='off') off('Остановлено клавишей Escape');
    else if(e.key==='Enter' && !e.shiftKey && !e.isComposing && e.target instanceof Element && e.target.closest('#prompt-textarea,textarea[name="prompt-textarea"],[contenteditable="true"][role="textbox"]')) {recordSendIntent('enter');}
  },true);
  document.addEventListener('submit',e=>{if(phase!=='off' && e.target instanceof Element && e.target.querySelector('#prompt-textarea,textarea[name="prompt-textarea"]')){recordSendIntent('submit');}},true);
  window.addEventListener('popstate',()=>{
    if(phase!=='off'&&route!==location.pathname&&(!currentChat(route)||currentChat(route)!==currentChat(location.pathname)))off('Переход в другой чат');
    else schedule();
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'&&recoveryVisibility==='hidden'){recoveryAttempts=0;recoveryAt=0;recoveryVisibility='visible';}
    schedule();
  });
  document.addEventListener('cg-go-send-intent',()=>recordSendIntent('go-native-send'));
  document.addEventListener('cg-tab-status-signal',schedule);
  document.addEventListener('cg-tab-status-signal',()=>{const v=statusSignal();diagRecord('status-signal',{kind:v?.kind||null,changed:v?.changed??null,run:diagAlias(v?.run)});});
  document.addEventListener('visibilitychange',()=>diagRecord('visibility',{value:document.visibilityState}));
  new MutationObserver(schedule).observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['data-testid','aria-label','aria-hidden','hidden','class','data-is-streaming','data-streaming','data-message-id','data-turn-id','data-turn','data-turn-role','data-message-author-role','data-turn-id-container','data-turn-key','data-chatgpt-search-message-ids','data-content-search-unit-key','data-final-response','data-response-body','data-talvt-turn-state','aria-busy','data-uploading','title','data-tooltip','data-busy','disabled']});
  setInterval(schedule,500);
  // A per-tab control; UI and Tampermonkey menu share the state machine.
  const panel=document.createElement('div'); panel.id='cg-auto-next-panel';
  const shadow=panel.attachShadow({mode:'open'});
  shadow.innerHTML=`<style>
    :host{all:initial;position:fixed;z-index:2147483000;display:block;font:13px/1.35 system-ui,sans-serif;color:var(--text-primary,CanvasText);color-scheme:light dark}.panel,.row{display:flex;align-items:center;gap:3px}.label{font-size:14px;cursor:grab;touch-action:none;user-select:none;opacity:.6;padding:5px}.label[data-dragging=true]{cursor:grabbing}:host([data-docked]) .label{display:none}button{border:0;border-radius:8px;min-height:32px;display:inline-flex;align-items:center;gap:5px;padding:5px 8px;color:inherit;background:transparent;font:550 13px/1 system-ui;cursor:pointer;white-space:nowrap}button:hover{background:color-mix(in srgb,currentColor 8%,transparent)}button[aria-pressed=true]{background:color-mix(in srgb,#438528 17%,transparent)}button:focus-visible{outline:2px solid #6489DA;outline-offset:2px}svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}button[aria-pressed=true] svg{color:#438528}
  </style><div class="panel"><div class="row"><span class="label" title="Перемести панель авто-next">⠿</span><button type="button" aria-label="Continue" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M20 7v5h-5M4 17v-5h5M20 12a8 8 0 0 0-14-5M4 12a8 8 0 0 0 14 5"/></svg><span>Continue</span></button></div></div>`;
  const toggle=shadow.querySelector('button'), dragHandle=shadow.querySelector('.label');
  function renderPanel() {
    const active=phase!=='off';
    const pressed=String(active), caption='Continue';
    if(toggle.getAttribute('aria-pressed')!==pressed) toggle.setAttribute('aria-pressed',pressed);
    if(toggle.lastElementChild.textContent!==caption) toggle.lastElementChild.textContent=caption;
    toggle.setAttribute('aria-label',active?'Continue · включено, нажми для остановки':'Continue · выключено, нажми для запуска');const path=toggle.querySelector('path');const shape=active?'M8 8h8v8H8z':'M20 7v5h-5M4 17v-5h5M20 12a8 8 0 0 0-14-5M4 12a8 8 0 0 0 14 5';if(path.getAttribute('d')!==shape)path.setAttribute('d',shape);
    const tooltip=note+(active?(untilMode?' · до результата':' · осталось '+remaining):'');
    if(toggle.title!==tooltip) toggle.title=tooltip;
    persist();
  }
  // Mount outside the SPA/body stacking contexts (including overflow/transform wrappers).
  // The UI is independent of message generation and of the presence of the go button.
  let fallbackPosition=false;
  const PANEL_POSITION_KEY='cg-auto-next-panel-position-v1';
  let customPosition=null, drag=null;
  try {
    const saved=JSON.parse(sessionStorage.getItem(PANEL_POSITION_KEY)||'null');
    if(saved&&Number.isFinite(saved.x)&&Number.isFinite(saved.y)) customPosition={x:saved.x,y:saved.y};
  } catch (_) {}
  function savePanelPosition() {
    try {
      if(customPosition) sessionStorage.setItem(PANEL_POSITION_KEY,JSON.stringify(customPosition));
      else sessionStorage.removeItem(PANEL_POSITION_KEY);
    } catch (_) {}
  }
  function hostStyle(name,value) {
    if(panel.style.getPropertyValue(name)!==value || panel.style.getPropertyPriority(name)!=='important') panel.style.setProperty(name,value,'important');
  }
  function positionPanel() {
    const slot=document.getElementById('cg-tab-action-control')?.shadowRoot?.getElementById('cg-workspace-auto-slot');
    if(slot&&!fallbackPosition){if(panel.parentNode!==slot)slot.appendChild(panel);panel.dataset.docked='true';for(const [name,value] of Object.entries({position:'static',display:'inline-block',visibility:'visible',opacity:'1','pointer-events':'auto',transform:'none',margin:'0',left:'auto',top:'auto',right:'auto',bottom:'auto'}))hostStyle(name,value);return;}
    delete panel.dataset.docked;
    if(panel.parentNode!==root) root.appendChild(panel);
    for(const [name,value] of Object.entries({position:'fixed',display:'block',visibility:'visible',opacity:'1','z-index':'2147483000','pointer-events':'auto',transform:'none',margin:'0',right:'auto',bottom:'auto'})) hostStyle(name,value);
    if(panel.hidden) panel.hidden=false;
    if(panel.hasAttribute('aria-hidden')) panel.removeAttribute('aria-hidden');
    const vw=window.innerWidth, vh=window.innerHeight;
    const clamp=(n,min,max)=>Math.max(min,Math.min(Math.max(min,max),n));
    const isArea=el=>visible(el)&&!el.closest('aside,nav,[data-testid="sidebar"]')&&el.getBoundingClientRect().width>180;
    const header=['#page-header','[data-testid="conversation-header"]','main header','header[role="banner"]','header'].map(sel=>[...document.querySelectorAll(sel)].find(el=>isArea(el)&&el.getBoundingClientRect().top<100&&el.getBoundingClientRect().bottom>0)).find(Boolean);
    const area=[...document.querySelectorAll('main,[role="main"]')].find(isArea);
    const hr=header?.getBoundingClientRect(), ar=area?.getBoundingClientRect();
    const side=[...document.querySelectorAll('aside,[data-testid="sidebar"],#stage-slideover-sidebar')].filter(visible).map(el=>el.getBoundingClientRect()).filter(r=>r.left<40&&r.right>40&&r.right<vw*.65);
    const sideRight=Math.max(0,...side.map(r=>r.right));
    const width=panel.offsetWidth||260, height=panel.offsetHeight||90;
    const left=customPosition?customPosition.x:fallbackPosition?vw-width-16:Math.max(hr?.left||0,ar?.left||0,sideRight)+16;
    const top=customPosition?customPosition.y:fallbackPosition?64:Math.max(48,Math.min(120,hr?hr.bottom+8:54));
    hostStyle('left',clamp(left,8,vw-width-8)+'px');
    hostStyle('top',clamp(top,8,vh-height-8)+'px');
  }
  function panelDiagnostic() {
    const r=panel.getBoundingClientRect();
    const x=r.left+r.width/2,y=r.top+r.height/2;
    const hit=panel.getRootNode()?.elementFromPoint?.(x,y)||document.elementFromPoint(x,y);
    return {connected:panel.isConnected,mountedAtRoot:panel.parentNode===root,docked:panel.hasAttribute('data-docked'),fallbackPosition,customPosition:customPosition?{...customPosition}:null,rect:{x:r.x,y:r.y,width:r.width,height:r.height},viewport:{width:innerWidth,height:innerHeight},display:getComputedStyle(panel).display,visibility:getComputedStyle(panel).visibility,zIndex:getComputedStyle(panel).zIndex,hitPanel:hit===panel,coveringTag:hit&&hit!==panel?hit.tagName:null};
  }
  // Drag only by the label, so moving the panel cannot toggle automation.
  dragHandle.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||drag) return;
    const r=panel.getBoundingClientRect();
    try {dragHandle.setPointerCapture(e.pointerId);} catch (_) {return;}
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,moved:false};
    dragHandle.dataset.dragging='true';
    e.preventDefault();
  });
  dragHandle.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id) return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.moved&&Math.hypot(dx,dy)<3) return;
    drag.moved=true;
    customPosition={x:drag.left+dx,y:drag.top+dy};
    positionPanel();
    // Save the reachable position, not an off-screen pointer coordinate.
    const r=panel.getBoundingClientRect();customPosition={x:r.left,y:r.top};
  });
  function finishDrag(e) {
    if(!drag||e.pointerId!==drag.id) return;
    const moved=drag.moved;drag=null;delete dragHandle.dataset.dragging;
    if(moved) savePanelPosition();
    if(dragHandle.hasPointerCapture(e.pointerId)) dragHandle.releasePointerCapture(e.pointerId);
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture']) dragHandle.addEventListener(event,finishDrag);
  toggle.addEventListener('click',()=>{
    if(phase!=='off') { off('Выключено вручную'); return; }
    if(!findGoButton()){note='Не найдена совместимая кнопка «го»';renderPanel();return;}
    if(arm(null)) schedule();
  });
  restoreSettings();
  diagRecord('initialized',{phase,remaining,storageStatus,restorePending:!!pendingRestore,navigation:performance.getEntriesByType('navigation')[0]?.type||null});
  renderPanel();positionPanel();schedule();
  window.addEventListener('resize',positionPanel,{passive:true});
  setInterval(positionPanel,500);
  GM_registerMenuCommand('Авто-next: включить (1–20 повторов)',()=>{
    if(phase!=='off'){alert('Авто-next уже включён. Сначала останови текущую цепочку.');return;}
    const raw=prompt('Сколько раз автоматически нажать «го» после завершения новых ответов? Только эта вкладка. 1–20.', '3');
    if(raw===null)return;
    if(!/^\d+$/.test(raw.trim())||!arm(Number(raw))) { if(!/^\d+$/.test(raw.trim())||Number(raw)<1||Number(raw)>20) alert('Введи целое число от 1 до 20.');return; }
    schedule(); alert('Авто-next включён. Лимит: '+remaining+'. Остановить: меню Tampermonkey или Escape.');
  });
  GM_registerMenuCommand('Авто-next: включить до результата',()=>{
    if(phase!=='off'){alert('Авто-next уже включён. Сначала останови текущую цепочку.');return;}
    if(arm(null)) schedule();
  });
  GM_registerMenuCommand('Авто-next: выключить',()=>off('Выключено вручную'));
  GM_registerMenuCommand('Авто-next: состояние',()=>alert('Авто-next: '+note+'\nПодтверждено отправок: '+sent+'\nОсталось кликов: '+(untilMode?'до результата':remaining)));
  GM_registerMenuCommand('Авто-next: показать панель справа',()=>{customPosition=null;savePanelPosition();fallbackPosition=true;positionPanel();renderPanel();});
  GM_registerMenuCommand('Авто-next: вернуть панель под заголовок',()=>{customPosition=null;savePanelPosition();fallbackPosition=false;positionPanel();renderPanel();});

  // Structural inspection only. No message text, HTML, URLs, input values, or arbitrary labels are copied.
  let capture=null, captureTimer=null, captureBanner=null;
  const structuralAttrs=['data-testid','data-message-author-role','data-turn','data-turn-role','data-role','data-message-role','data-author-role','data-author','role','slot','part'];
  function safeToken(v) { return typeof v==='string' && /^[a-zA-Z0-9_:.\-]{1,100}$/.test(v) ? v : '[redacted]'; }
  function describeNode(el) {
    const attrs={};
    for(const name of structuralAttrs) if(el.hasAttribute(name)) attrs[name]=safeToken(el.getAttribute(name));
    return {tag:el.localName,classes:[...el.classList].slice(0,18).map(safeToken),attrs,
      otherAttributeNames:el.getAttributeNames().filter(n=>!structuralAttrs.includes(n)&&n!=='class').slice(0,25),
      childTags:[...el.children].slice(0,12).map(c=>c.localName),children:el.childElementCount,shadow:!!el.shadowRoot};
  }
  function structuralPath(path) {return path.filter(el=>el?.nodeType===1).slice(0,24).map(describeNode);}
  function structureSummary() {
    const {roots,frames,inaccessible}=availableRoots(), shadows=[], frameCount=document.querySelectorAll('iframe').length;
    for(let i=0;i<roots.length && i<50;i++) for(const el of roots[i].querySelectorAll('*')) {
      if(el.shadowRoot && el.id!=='cg-auto-next-panel') shadows.push(describeNode(el));
    }
    const selectors=['[data-chatgpt-conversation-selection-target]','[data-turn-key]','[data-user-message-bubble]','[data-final-response]','[data-dil-response]','[data-talvt-turn-state]','main','[role="main"]','article','[role="article"]','[role="log"]','[data-message-author-role]','[data-turn]','[data-turn-role]','[data-role]','[data-message-role]','[data-author-role]','[data-author]','[data-message-id]','[data-turn-id]','[data-testid*="message" i]','[data-testid*="turn" i]','.markdown','[data-message-content]'];
    return {frameCount,accessibleFrameCount:frames.length,inaccessibleFrameCount:inaccessible,roleElements:roots.flatMap(r=>[...r.querySelectorAll('[data-role]')]).slice(0,25).map(el=>({tag:el.localName,role:safeToken(el.getAttribute('data-role')),children:el.childElementCount})),openShadowHosts:shadows,counts:Object.fromEntries(selectors.map(sel=>[sel,roots.reduce((n,r)=>n+r.querySelectorAll(sel).length,0)])),lightDomCounts:Object.fromEntries(selectors.map(sel=>[sel,document.querySelectorAll(sel).length]))};
  }
  function captureEnd() {
    if(captureTimer!==null)clearTimeout(captureTimer);captureTimer=null;
    captureBanner?.remove();captureBanner=null;capture=null;
  }
  function captureStart() {
    captureEnd();
    // Explicit diagnostic action disables automation so a diagnostic click cannot send a request.
    if(phase!=='off')off('Остановлено для диагностики разметки');
    capture={user:null,assistant:null};connectCaptureDocs();
    captureBanner=document.createElement('div');captureBanner.setAttribute('role','status');
    captureBanner.style.cssText='position:fixed!important;top:12px!important;left:50%!important;transform:translateX(-50%)!important;z-index:2147483647!important;background:#252525!important;color:white!important;padding:12px 18px!important;border-radius:8px!important;font:14px system-ui!important;pointer-events:none!important;max-width:90vw!important';
    captureBanner.textContent='Диагностика: кликни по тексту своего последнего сообщения. Escape — отмена.';root.append(captureBanner);
    captureTimer=setTimeout(captureEnd,120000);
  }
  function captureClick(e){
    if(!capture||!e.isTrusted)return;
    const path=e.composedPath();
    if(path.some(el=>el===panel||el===captureBanner||el?.nodeType===1&&el.matches('button,a,input,textarea,select,[role="button"],[contenteditable="true"]')))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(!capture.user){capture.user=structuralPath(path);captureBanner.textContent='Теперь кликни по обычному тексту последнего ответа ChatGPT.';return;}
    capture.assistant=structuralPath(path);
    const result={version:'1.4.0',kind:'message-structure',...capture,structure:structureSummary(),signal:statusSignal(),goSend:(()=>{try{return JSON.parse(root.getAttribute('data-cg-go-send-diagnostic')||'null');}catch(_){return null;}})()};
    captureEnd();GM_setClipboard(JSON.stringify(result,null,2),'text');
    alert('Структура двух сообщений скопирована. Вставь её в чат. Текст сообщений не копируется.');
  }
  const captureDocs=new WeakSet();
  function connectCaptureDocs(){for(const d of availableRoots().roots.filter(r=>r.nodeType===9)){if(captureDocs.has(d))continue;captureDocs.add(d);d.addEventListener('click',captureClick,true);d.addEventListener('keydown',e=>{if(e.key==='Escape'){if(capture)captureEnd();else if(phase!=='off')off('Остановлено клавишей Escape');}},true);}}
  connectCaptureDocs();
  document.addEventListener('keydown',e=>{if(capture&&e.key==='Escape')captureEnd();},true);
  GM_registerMenuCommand('Авто-next: снять разметку двух сообщений',captureStart);
  GM_registerMenuCommand('Авто-next: скачать расширенную диагностику (JSON)',diagDownload);
  GM_registerMenuCommand('Авто-next: скопировать расширенную диагностику',()=>GM_setClipboard(JSON.stringify(diagExport(),null,2),'text'));

  GM_registerMenuCommand('Авто-next: скопировать диагностику',()=>{observe(snapshot());GM_setClipboard(JSON.stringify({version:'1.4.0',phase,note,observation,sent,remaining,storageStatus,restorePending:!!pendingRestore,untilResult:untilMode,button:!!findGoButton(),panel:panelDiagnostic(),structure:structureSummary(),journal:{events:diagEvents.length,dropped:diagDropped,last:diagEvents.at(-1)||null},...last},null,2),'text');});
})();
