// ==UserScript==
// @name         Авито — ожидание доступности заказа
// @namespace    local.avito.order-watch
// @version      1.1.3
// @updateURL    https://raw.githubusercontent.com/closertoreal/userscripts/main/avito_order_watch.user.js
// @downloadURL  https://raw.githubusercontent.com/closertoreal/userscripts/main/avito_order_watch.user.js
// @description  Ручное наблюдение за карточкой: обновление, уведомление и мигание при доступности покупки или публикации своего объявления.
// @match        https://www.avito.ru/*
// @match        https://avito.ru/*
// @run-at       document-idle
// @noframes
// @grant        GM_notification
// @grant        GM_setClipboard
// ==/UserScript==
(() => {
  'use strict';
  const KEY = 'avito-order-watch-v1:';
  const BUY = /^(?:купить с доставкой|купить|заказать с доставкой|оформить заказ)[.!]?$/iu;
  const EXACT = /^(?:купить с доставкой|заказать с доставкой)[.!]?$/iu;
  const MARKER = '[data-marker="delivery-item-button-main"]';
  const CONTROL = 'button,a[href],[role="button"],input[type="button"],input[type="submit"]';
  const INTERVAL = 20000, MAX_WAIT = 60 * 60 * 1000;
  const idOf = path => path.match(/_(\d+)\/?$/)?.[1] || null;
  const norm = s => String(s || '').replace(/\s+/g,' ').trim();
  function active(el) {
    if (!el || !el.isConnected || !el.getClientRects().length || el.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"],[disabled]') || el.matches(':disabled')) return false;
    for (let p = el; p && p.nodeType === 1; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.display === 'none' || s.visibility !== 'visible' || s.pointerEvents === 'none' || Number(s.opacity) === 0) return false;
    }
    return true;
  }
  function label(el) { return [el.innerText, el.getAttribute('aria-label'), el.value].map(norm).filter(Boolean); }
  const outsideItem = el => el.closest('[data-marker*="recommend" i],[data-marker="item"],[data-marker*="similar" i],header,footer,nav,[role="dialog"]');
  // Owner text must be on the item itself, not the description, reviews or recommendations.
  const EXCLUDED_OWNER = '[data-marker*="description" i],[data-marker*="review" i],[data-marker*="recommend" i],[data-marker*="similar" i],[data-marker*="seller-info" i],article[itemprop="description"], [itemprop="description"],h1,header,footer,nav,aside,[role="dialog"],textarea,input';
  const STATUS_CONTEXT = '[role="status"],[role="alert"],[data-marker*="status" i],[data-marker*="banner" i],[data-marker*="moderation" i],[data-marker*="notice" i],[data-marker*="alert" i]';
  const PENDING = /^(?:(?:ваше )?объявление (?:на проверке|на модерации|проверяется|проходит проверку|проверяется модератором)|(?:мы )?проверяем (?:ваше )?объявление|(?:идёт|идет) проверка объявления|проверка объявления(?: ещё не завершена)?|объявление отправлено на проверку|(?:мы )?проверяем (?:ваши )?изменения|изменения (?:на проверке|на модерации|проверяются)|(?:идёт|идет) проверка изменений)[.!]?$/iu;
  const PUBLISHED = /^(?:(?:ваше )?объявление (?:опубликовано|активно|размещено|доступно покупателям|видно покупателям|уже на авито|прошло проверку)|проверка объявления завершена|изменения опубликованы|изменения прошли проверку)[.!]?$/iu;
  const NEGATIVE = /^(?:(?:ваше )?объявление (?:не опубликовано|не прошло проверку|отклонено|заблокировано|снято с публикации|скрыто|в архиве|продано|неактивно|недоступно|не видно покупателям)|(?:срок размещения объявления|срок публикации объявления) истёк)[.!]?$/iu;
  const SHORT_PENDING = /^(?:на проверке|на модерации|проверяется|проверка)[.!]?$/iu;
  const SHORT_READY = /^(?:опубликовано|активно|размещено|проверка пройдена)[.!]?$/iu;
  const SHORT_NEG = /^(?:отклонено|заблокировано|скрыто|снято с публикации|в архиве|продано|неактивно|не опубликовано|не прошло проверку|черновик)[.!]?$/iu;
  const OWNER_EDIT = /^(?:редактировать(?: объявление)?|изменить объявление)[.!]?$/iu;
  const OWNER_REMOVE = /^снять (?:объявление )?с публикации[.!]?$/iu;
  function ownerEvidence(doc=document) {
    const region = doc.querySelector('main') || doc.body;
    const evidence = {pending:false,published:false,negative:false,edit:false,remove:false,exactEdit:false,exactRemove:false,signals:[]};
    const mark=(kind,el,t)=>{evidence[kind]=true;if(evidence.signals.length<20)evidence.signals.push({kind,text:t,marker:(el.closest('[data-marker]')?.getAttribute('data-marker')||'').slice(0,100)});};
    for(const el of region.querySelectorAll(CONTROL)) {
      if(outsideItem(el)||el.closest(EXCLUDED_OWNER)||!active(el))continue;
      for(const t of label(el)) {
        if(OWNER_EDIT.test(t)){mark('edit',el,t);if(el.closest('[data-marker="item-view-seller/edit-button"]'))evidence.exactEdit=true;}
        if(OWNER_REMOVE.test(t)){mark('remove',el,t);if(el.closest('[data-marker="item-view-seller/close-button"]'))evidence.exactRemove=true;}
      }
    }
    for(const el of region.querySelectorAll('div,span,p,section,strong,b,small,h2,h3,[role="status"],[role="alert"],[data-marker]')) {
      if(outsideItem(el)||el.closest(EXCLUDED_OWNER)||el.closest(CONTROL))continue;
      const t=norm(el.textContent);if(!t||t.length>100)continue;
      const semantic=!!el.closest(STATUS_CONTEXT);
      const kind=PENDING.test(t)||(semantic&&SHORT_PENDING.test(t))?'pending':NEGATIVE.test(t)||(semantic&&SHORT_NEG.test(t))?'negative':PUBLISHED.test(t)||(semantic&&SHORT_READY.test(t))?'published':null;
      if(!kind||!active(el))continue;
      // Avoid counting an ancestor enclosing excluded content or unrelated controls.
      if(el.querySelector(EXCLUDED_OWNER)||el.querySelector(CONTROL))continue;
      if(!evidence.signals.some(x=>x.kind===kind&&x.text===t))mark(kind,el,t);
    }
    return evidence;
  }
  function classify(doc = document, target='buyer') {
    const title = doc.querySelector('h1,[data-marker="item-view/title-info"]');
    const blocked = /доступ ограничен|подтвердите, что вы не робот|слишком много запросов|access denied|too many requests|captcha/iu.test(norm(doc.title)+' '+norm(title?.innerText));
    if (blocked || doc.querySelector('iframe[src*="captcha"],form[action*="captcha"],[data-marker="captcha"]')) return 'blocked';
    if(target==='seller') {
      const e=ownerEvidence(doc);
      if(e.pending)return 'moderating';
      if(e.negative)return 'unpublished';
      if(e.published)return 'published';
      if(title&&active(title)&&e.exactEdit&&e.exactRemove)return 'owner-controls-confirmed';
      if(title&&active(title)&&e.edit&&e.remove)return 'owner-controls';
      return 'unknown';
    }
    const reserved = doc.querySelector('[data-marker="item-view/banner/reserved"]');
    if (reserved && active(reserved)) return 'waiting';
    if (!title || !active(title)) return 'unknown';
    for (const marker of doc.querySelectorAll(MARKER)) {
      const candidates = new Set([marker.matches(CONTROL) ? marker : null, marker.closest(CONTROL), ...marker.querySelectorAll(CONTROL)]);
      for (const el of candidates) if (el && !outsideItem(el) && active(el) && label(el).some(t => BUY.test(t))) return 'ready';
    }
    const region = doc.querySelector('main') || doc.body;
    for (const el of region.querySelectorAll(CONTROL)) {
      if (outsideItem(el)) continue;
      if (active(el) && label(el).some(t => EXACT.test(t))) return 'ready';
    }
    return 'waiting';
  }
  const itemId = idOf(location.pathname);
  if (!itemId || document.getElementById('avito-order-watch-host')) return;
  const key = KEY + itemId;
  const get = () => { try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { return null; } };
  function set(x) { try { if(x) sessionStorage.setItem(key, JSON.stringify(x)); else sessionStorage.removeItem(key); return true; } catch { return false; } }
  let state = get(), target = state?.target || 'buyer', observed = 'unknown', reloadAt = 0, baseTitle = document.title, appliedTitle = null, blinkStart = Date.now(), lastCheck = 0, lastRoute = location.pathname, removed = false;
  const host = document.createElement('div'); host.id = 'avito-order-watch-host';
  host.style.cssText = 'position:fixed;right:18px;bottom:24px;z-index:2147483646;';
  const shadow = host.attachShadow({mode:'open'});
  shadow.innerHTML = `<style>:host{all:initial} .panel{font:13px/1.35 Arial,sans-serif;background:#fff;color:#171717;border:1px solid #e0e0e0;border-radius:13px;padding:10px 12px;box-shadow:0 3px 15px #0002;max-width:240px} .head{display:flex;align-items:center;gap:8px} .dot{width:9px;height:9px;border-radius:50%;background:#a3a3a3;flex:none} .dot.watch{background:#e8ad32}.dot.ready{background:#2ca85d}.dot.error{background:#d44} button{font:600 13px Arial;border:0;border-radius:8px;padding:8px 10px;cursor:pointer;background:#ebebeb;color:#222;margin-top:8px;width:100%} button.start{background:#00aaff;color:white} select{font:12px Arial;width:100%;margin-top:7px;padding:5px;border:1px solid #ddd;border-radius:6px;background:white;color:#222} button.diag{font:11px Arial;background:transparent;margin-top:4px;padding:4px;color:#666;text-decoration:underline} small{display:block;color:#666;margin-top:5px;font-size:11px} strong{font-size:13px}.head{cursor:grab;touch-action:none;user-select:none;min-height:24px}.head:active{cursor:grabbing}.head strong{flex:1;min-width:0}.head button{flex:none;width:24px;height:24px;margin:0;padding:2px;background:transparent;color:#666;font:18px Arial;cursor:pointer}.head button:hover{background:#eee}.panel{box-sizing:border-box;width:min(264px,calc(100vw - 24px));max-width:100%}.handle{font-size:14px;color:#777;flex:none}</style><div class="panel"><div class="head" tabindex="0" aria-label="Переместить панель (стрелками или перетаскиванием)"><span class="handle" aria-hidden="true">⋮⋮</span><span class="dot" id="dot"></span><strong id="status">Проверка заказа</strong><button type="button" id="resetPosition" title="Вернуть к цене" aria-label="Вернуть к цене">↶</button></div><small id="detail"></small><select id="target" aria-label="Что отслеживать"><option value="buyer">Чужое — можно заказать</option><option value="seller">Моё — опубликовано</option></select><button id="toggle" type="button" class="start">Ждать доступности</button><button id="diagnostic" class="diag" type="button">Диагностика</button></div>`;
  document.body.append(host);
  const $ = x => shadow.getElementById(x);
  // Position preference is independent of the per-item watching session.
  const POSITION_KEY='avito-order-watch-position-v1';
  let manualPosition=null, drag=null, layoutPending=false;
  try { const p=JSON.parse(localStorage.getItem(POSITION_KEY)||'null'); if(Number.isFinite(p?.x)&&Number.isFinite(p?.y))manualPosition=p; } catch(_){}
  function savePosition(){try{if(manualPosition)localStorage.setItem(POSITION_KEY,JSON.stringify(manualPosition));else localStorage.removeItem(POSITION_KEY);}catch(_){}}
  function priceAnchor(){
    const region=document.querySelector('main')||document.body;
    const price=[...region.querySelectorAll('[data-marker="item-view/item-price"],[data-marker="item-view/price"],[data-marker="item-view/price-value"],[itemprop="price"]')].find(el=>!outsideItem(el)&&active(el));
    if(!price)return null;
    const delivery=[...region.querySelectorAll(MARKER)].find(el=>!outsideItem(el)&&active(el));
    let candidate=null;
    for(let p=price.parentElement;p&&p!==region&&p!==document.body;p=p.parentElement){
      const r=p.getBoundingClientRect();if(r.width>Math.min(innerWidth*.8,720)||r.height>1800||outsideItem(p))break;
      if(r.width>=180&&(!delivery||p.contains(delivery))) {candidate=p;break;}
      if(!delivery&&r.width>=180)candidate=p;
    }
    return candidate?.getBoundingClientRect().width>0?candidate:null;
  }
  function styleSet(key,value){if(host.style[key]!==value)host.style[key]=value;}
  function fixedPosition(x,y){
    if(host.parentElement!==document.body)document.body.append(host);
    styleSet('position','fixed');styleSet('right','auto');styleSet('bottom','auto');styleSet('margin','0px');
    const w=host.offsetWidth||264,h=host.offsetHeight||160;
    styleSet('left',Math.max(8,Math.min(x,innerWidth-w-8))+'px');styleSet('top',Math.max(8,Math.min(y,innerHeight-h-8))+'px');
  }
  function layout(){
    if(removed)return;
    if(manualPosition){fixedPosition(manualPosition.x,manualPosition.y);return;}
    const a=priceAnchor();
    if(!a){fixedPosition(innerWidth-(host.offsetWidth||264)-18,innerHeight-(host.offsetHeight||160)-24);return;}
    const r=a.getBoundingClientRect(),w=host.offsetWidth||264;
    if(r.right+12+w+8<=innerWidth){
      if(host.parentElement!==document.body)document.body.append(host);
      styleSet('position','absolute');styleSet('right','auto');styleSet('bottom','auto');styleSet('margin','0px');styleSet('left',(r.right+scrollX+12)+'px');styleSet('top',(r.top+scrollY)+'px');
    }else{
      // In-flow below the price block: do not cover the purchase controls on narrow screens.
      if(a.nextElementSibling!==host)a.after(host);
      styleSet('position','relative');styleSet('left','auto');styleSet('top','auto');styleSet('right','auto');styleSet('bottom','auto');styleSet('margin','8px 0px');
    }
  }
  function queueLayout(){if(layoutPending||removed)return;layoutPending=true;requestAnimationFrame(()=>{layoutPending=false;layout();});}
  const head=shadow.querySelector('.head');
  head.addEventListener('pointerdown',e=>{if(e.button!==0||e.target.closest('button'))return;const r=host.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,moved:false};// Window listeners keep drag alive even if the host is moved from a narrow in-flow position.
    e.preventDefault();});
  function moveDrag(e){if(!drag||drag.id!==e.pointerId)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(!drag.moved&&Math.hypot(dx,dy)<4)return;drag.moved=true;fixedPosition(drag.left+dx,drag.top+dy);const r=host.getBoundingClientRect();manualPosition={x:r.left,y:r.top};e.preventDefault();}
  window.addEventListener('pointermove',moveDrag);
  const endDrag=e=>{if(!drag||drag.id!==e.pointerId)return;if(drag.moved)savePosition();drag=null;};
  for(const name of ['pointerup','pointercancel'])window.addEventListener(name,endDrag);
  head.addEventListener('keydown',e=>{if(e.target!==head||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();const r=host.getBoundingClientRect(),d=e.shiftKey?30:10;fixedPosition(r.left+(e.key==='ArrowRight'?d:e.key==='ArrowLeft'?-d:0),r.top+(e.key==='ArrowDown'?d:e.key==='ArrowUp'?-d:0));const b=host.getBoundingClientRect();manualPosition={x:b.left,y:b.top};savePosition();});
  $('resetPosition').addEventListener('click',()=>{manualPosition=null;savePosition();layout();});
  window.addEventListener('resize',queueLayout);window.addEventListener('scroll',queueLayout,{passive:true});
  layout();
  // On a new idle card infer ownership from visible management actions or explicit seller banner.
  if(!state){const e=ownerEvidence();if(e.edit||e.remove||e.pending||e.published)target='seller';}
  function render() {
    const watching = state?.mode === 'watch', ready = state?.mode === 'ready', error = state?.mode === 'error';
    $('dot').className = 'dot ' + (watching?'watch':ready?'ready':error?'error':'');
    const seller=(state?.target||target)==='seller';
    $('target').value=state?.target||target; $('target').disabled=watching||ready;
    $('status').textContent = watching?(seller?'Жду публикации объявления':'Жду доступности заказа'):ready?(seller?(state.inferred?'Проверка, похоже, завершена':'Объявление опубликовано!'):'Можно заказать!'):error?'Наблюдение остановлено':seller?'Отслеживание публикации':'Отслеживание заказа';
    $('detail').textContent = watching ? (seller?(observed==='moderating'?'На проверке · ':observed==='unpublished'?'Не опубликовано · ':observed==='owner-controls-confirmed'?'Действия владельца найдены · ':'Статус не распознан · '):(observed==='unknown'?'Карточка загружается · ':''))+'Обновление через ' + (Number.isFinite(reloadAt)?Math.max(0,Math.ceil((reloadAt-Date.now())/1000))+' с':'…') : ready ? (seller?(state.inferred?'Доступно снятие с публикации — проверь доставку':'Проверь, доступна ли доставка покупателю'):'Открой кнопку покупки на странице') : error ? state.reason : 'Обновление каждые 20 с · до 1 часа';
    $('toggle').textContent = watching?'Остановить':ready?'Сбросить уведомление':seller?'Ждать публикации':'Ждать доступности';
    $('toggle').className = watching||ready?'':'start';
  }
  // Title ownership and elapsed-time blink adapted from ChatGPT tab-status v1.0.7.
  function renderTitle() {
    if (appliedTitle === null || document.title !== appliedTitle) baseTitle = document.title;
    if (state?.mode !== 'ready' || !document.hidden) {
      if (appliedTitle !== null && document.title === appliedTitle) document.title = baseTitle;
      appliedTitle = null; return;
    }
    const title = Math.floor((Date.now()-blinkStart)/1000)%2 === 0 ? (state.target==='seller'?(state.inferred?'🟡 ПРОВЕРЬ ПУБЛИКАЦИЮ | ':'🟢 ОПУБЛИКОВАНО | '):'🟢 МОЖНО ЗАКАЗАТЬ | ')+baseTitle : baseTitle;
    if (document.title !== title) document.title = title;
    appliedTitle = title;
  }
  function stop(reason) {
    state = reason ? {mode:'error',reason,target:state?.target||target} : null;
    set(state); render(); renderTitle();
  }
  function notify(inferred=false) {
    const name = norm(document.querySelector('h1,[data-marker="item-view/title-info"]')?.innerText) || baseTitle;
    const seller=state?.target==='seller';
    state = {mode:'ready',at:Date.now(),target:seller?'seller':'buyer',inferred};
    set(state); blinkStart = Date.now(); render(); renderTitle();
    try { GM_notification({title:seller?(inferred?'Авито: проверка, похоже, завершена':'Авито: объявление опубликовано!'):'Авито: можно заказать!',text:seller?name+(inferred?' — доступно снятие с публикации. Проверь публикацию и доставку.':' — проверь доступность доставки.'):name,timeout:0,onclick:()=>{window.focus();}}); }
    catch { /* Persistent panel and blinking remain if notification fails. */ }
  }
  function scan(force=false) {
    if (removed || idOf(location.pathname) !== itemId) return;
    if (state?.mode !== 'watch') return;
    const now = Date.now();
    if (!force && now-lastCheck < 500) return;
    lastCheck = now; observed = classify(document,state.target||'buyer');
    if (observed === 'blocked') { stop('Авито ограничил доступ. Проверь страницу вручную.'); return; }
    if(observed==='moderating' && !state.sawModeration){state.sawModeration=true;if(!set(state)){stop('Не удалось сохранить состояние.');return;}}
    // The exact owner controls are observed in the user's live diagnostic.
    // Their presence alone is a qualified indication, not proof of delivery availability.
    const inferred=state.target==='seller'&&(observed==='owner-controls-confirmed'||(state.sawModeration&&observed==='owner-controls'));
    if (observed === 'ready'||observed==='published'||inferred) {
      // Give the seller UI time to hydrate; moderation or negative signals take priority.
      const candidate=inferred?'inferred':'explicit';
      if(sellerCandidate!==candidate){sellerCandidate=candidate;sellerReadySince=now;}
      if(state.target!=='seller'||(now-sellerReadySince>=(inferred?3000:1500) && sellerReadySince!==0)){notify(inferred);return;}
    } else {sellerReadySince=0;sellerCandidate='';}
    if (now >= state.until) { stop('Истёк 1 час наблюдения.'); return; }
    if (now >= reloadAt && document.readyState === 'complete') {
      reloadAt = Infinity;
      if (!set(state)) { stop('Не удалось сохранить состояние.'); return; }
      location.reload(); return;
    }
    render();
  }
  let sellerReadySince=0,sellerCandidate='';
  function begin() {
    sellerReadySince=0;sellerCandidate='';
    state = {mode:'watch',target,until:Date.now()+MAX_WAIT}; reloadAt=Date.now()+INTERVAL;
    if (!set(state)) { stop('Хранилище браузера недоступно.'); return; }
    scan(true); render();
  }
  $('target').addEventListener('change',()=>{target=$('target').value;render();});
  $('diagnostic').addEventListener('click',()=>{const e=ownerEvidence();const hints=[...document.querySelectorAll(STATUS_CONTEXT)].filter(el=>!outsideItem(el)&&!el.closest(EXCLUDED_OWNER)&&active(el)).map(el=>({marker:(el.getAttribute('data-marker')||el.getAttribute('role')||'').slice(0,100),text:norm(el.innerText)})).filter(x=>x.text.length<=160&&/публик|провер|модера|объявлен|доставк|актив|скрыт/iu.test(x.text)).slice(0,12);const d={version:'1.1.2',target:state?.target||target,mode:state?.mode||'idle',sawModeration:!!state?.sawModeration,classification:classify(document,state?.target||target),owner:e,statusHints:hints};const text=JSON.stringify(d,null,2);try{GM_setClipboard(text,'text');$('diagnostic').textContent='Диагностика скопирована';}catch{window.prompt('Скопируй диагностику',text);}});
  $('toggle').addEventListener('click', () => state?.mode==='watch'||state?.mode==='ready' ? stop() : begin());
  document.addEventListener('visibilitychange',()=>{renderTitle(); scan(true);});
  window.addEventListener('focus',()=>{renderTitle(); scan(true);});
  window.addEventListener('pagehide',()=>{if(appliedTitle!==null&&document.title===appliedTitle) document.title=baseTitle;});
  if(state?.mode==='watch') reloadAt=Date.now()+INTERVAL;
  const tick=setInterval(()=>{
    if(location.pathname!==lastRoute && idOf(location.pathname)!==itemId) { stop(); removed=true; clearInterval(tick); observer.disconnect(); window.removeEventListener('resize',queueLayout); window.removeEventListener('scroll',queueLayout); window.removeEventListener('pointermove',moveDrag); window.removeEventListener('pointerup',endDrag); window.removeEventListener('pointercancel',endDrag); host.remove(); return; }
    scan(); renderTitle();
  },500);
  const observer = new MutationObserver(records=>{scan();if(records.some(r=>r.target!==host&&!host.contains(r.target)))queueLayout();});
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','aria-disabled','hidden','class','style','aria-hidden','inert']});
  render(); scan(true); renderTitle();
})();
