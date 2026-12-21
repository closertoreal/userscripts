// ==UserScript==
// @name         ChatGPT: кнопки «го» и «next»
// @namespace    https://chatgpt.com/
// @version      1.8.6
// @description  «го» отправляет команду с 2-orchestrator, «орк» вставляет упоминание.
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @grant        none
// @updateURL    https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_go.user.js
// @downloadURL  https://raw.githubusercontent.com/closertoreal/userscripts/main/chatgpt_go.user.js
// ==/UserScript==

(() => {
  'use strict';

  const ID = 'tm-chatgpt-go-button';
  const STYLE_ID = 'tm-chatgpt-go-style';
  const GO_PROMPT = 'го';
  const APP = '2-orchestrator', PATH = 'app://plugins_6b1bce9235048191af5a4af4ffc41dcc';
  const ORK = 'tm-chatgpt-ork-button';
  const CHAT = 'tm-chatgpt-chat-button';
  const MIN = 'tm-chatgpt-min-button';
  const MAX = 'tm-chatgpt-max-button';
  const EDITOR_SELECTORS = [
    '.ProseMirror[data-composer-markdown][contenteditable="true"]',
    '[data-composer-input] [contenteditable="true"]',
    '#prompt-textarea[contenteditable="true"]',
    'form[data-type="unified-composer"] [contenteditable="true"]',
    'textarea[name="prompt-textarea"]'
  ];

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      :is(#${ID},#${ORK},#${CHAT},#${MIN},#${MAX}){
        all: initial !important;
        box-sizing: border-box !important; position:absolute !important; z-index:25 !important;
        left:-58px !important; bottom:9px !important;
        width:48px !important; min-width:48px !important; max-width:48px !important;
        height:32px !important; min-height:32px !important; max-height:32px !important;
        display:flex !important; align-items:center !important; justify-content:center !important;
        flex:none !important; margin:0 !important; padding:0 !important;
        border:0 !important; border-radius:16px !important;
        background:color-mix(in srgb,var(--text-primary,CanvasText) 7%,var(--main-surface-primary,Canvas)) !important; color:var(--text-primary,CanvasText) !important;
        font:550 13px/18px system-ui,sans-serif !important;
        white-space:nowrap !important; text-align:center !important; cursor:pointer !important;
        user-select:none !important; transition:background .15s ease !important;
      }
      :is(#${ID},#${ORK},#${CHAT},#${MIN},#${MAX}) > .tm-go-label{
        all:initial !important; display:block !important; flex:none !important;
        font:inherit !important; color:inherit !important; white-space:nowrap !important;
        text-align:center !important; margin:0 !important; padding:0 !important;
      }
      :is(#${ID},#${ORK},#${CHAT},#${MIN},#${MAX})::before, :is(#${ID},#${ORK},#${CHAT},#${MIN},#${MAX})::after{content:none !important;}
      :is(#${ID},#${ORK},#${CHAT},#${MIN},#${MAX}):hover{background:color-mix(in srgb, currentColor 8%, transparent) !important;}
      :is(#${ID},#${ORK},#${CHAT},#${MIN},#${MAX}):active{background:color-mix(in srgb, currentColor 14%, transparent) !important;}
      @media(prefers-reduced-motion:reduce){:is(#${ID},#${ORK},#${CHAT},#${MIN},#${MAX}){transition:none !important;}}
      :is(#${ID},#${ORK},#${CHAT},#${MIN},#${MAX}):focus-visible{outline:2px solid currentColor !important;outline-offset:2px !important;}
      :is(#${ID},#${ORK},#${CHAT},#${MIN},#${MAX})[data-busy="true"]{cursor:wait !important;opacity:.75 !important;}
      :is(#${ID},#${ORK},#${CHAT},#${MIN},#${MAX})[data-warning="true"]{background:color-mix(in srgb,#D97706 15%,transparent) !important;}
      #${ORK}{left:-266px !important;}
      #${ID}{left:-214px !important;}
      #${MIN}{left:-110px !important;}
      #${CHAT}{left:-162px !important;}
      form[data-cg-go-inset]{padding-left:268px !important;box-sizing:border-box !important;}
      form[data-cg-go-inset] > #${ORK}{left:4px !important;}
      form[data-cg-go-inset] > #${ID}{left:56px !important;}
      form[data-cg-go-inset] > #${CHAT}{left:108px !important;}
      form[data-cg-go-inset] > #${MIN}{left:160px !important;}
      form[data-cg-go-inset] > #${MAX}{left:212px !important;}
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  let attachedForm = null;
  let observedForm = null;
  let scheduled = false;
  let busy = false;
  const warningTimers = new Map();
  const titleFor = command => command==="орк" ? "Вставить 2-orchestrator без отправки" : `Отправить отдельное сообщение «${command}»`;
  function makeButton(id, command) {
    const button = document.createElement('button');
    button.id = id;
    button.type = 'button';
    const label = document.createElement('span');
    label.className = 'tm-go-label';
    label.textContent = command;
    button.appendChild(label);
    button.title = titleFor(command);
    button.setAttribute('aria-label', titleFor(command));
    return button;
  }
  const button = makeButton(ID, 'го');
  const ork = makeButton(ORK,'орк');
  const chat = makeButton(CHAT,'ЧАТ');
  const min = makeButton(MIN,'MIN'), max = makeButton(MAX,'MAX');
  button.dataset.cgGoProtocol='mention-v3';

  const visible = el => {
    const r = el.getBoundingClientRect();
    return r.width > 30 && r.height > 10 && getComputedStyle(el).visibility !== 'hidden';
  };

  function findEditor() {
    for (const selector of EDITOR_SELECTORS) {
      const options = [...document.querySelectorAll(selector)]
        .filter(el => el.closest('form') && visible(el));
      if (options.length) return options[options.length - 1];
    }
    return null;
  }

  function readText(el) {
    const value = ('value' in el) ? el.value : (el.innerText || el.textContent || '');
    return value.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  }

  const model = el => el?.pmViewDesc?.node?.toJSON?.();
  const target = n => n?.type==='appMention' && n.attrs?.path===PATH && n.attrs.name===APP;
  function commandMatches(el, command) {
    const blocks=model(el)?.content;
    const nodes=blocks?.[0]?.content;
    return blocks?.length===1 && blocks[0].type==='paragraph' && nodes?.length===2 &&
      target(nodes[0]) && nodes[1].type==='text' && nodes[1].text.trim()===command;
  }
  const textShape = el => {const t=el?readText(el):'';return {length:t.length,lines:t.split('\n').length,nonemptyLines:t.split('\n').filter(l=>l.trim()).length};};

  function warn(button, command, message) {
    clearTimeout(warningTimers.get(button));
    button.dataset.warning = 'true';
    button.title = message;
    warningTimers.set(button, setTimeout(() => {
      delete button.dataset.warning;
      button.title = titleFor(command);
      warningTimers.delete(button);
    }, 2600));
  }

  function updatePlacement() {
    if (!attachedForm || !button.isConnected) return;
    const r = attachedForm.getBoundingClientRect();
    attachedForm.toggleAttribute('data-cg-go-inset', r.left < 270);
    for(const control of [button,ork,chat,min,max]){
      const label=control.firstElementChild;
      const ctx=document.createElement('canvas').getContext('2d');
      if(!ctx||!label)continue;
      label.style.setProperty('transform','none','important');
      const css=getComputedStyle(label);
      ctx.font=css.fontWeight+' '+css.fontSize+' '+css.fontFamily;
      ctx.textAlign='center';
      const m=ctx.measureText(label.textContent);
      const probe=document.createElement('span');
      probe.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
      label.append(probe);
      const baseline=probe.getBoundingClientRect().top;
      probe.remove();
      const r=control.getBoundingClientRect(), l=label.getBoundingClientRect();
      const dx=r.left+r.width/2-(l.left+l.width/2+(m.actualBoundingBoxRight-m.actualBoundingBoxLeft)/2);
      const dy=r.top+r.height/2-(baseline+(m.actualBoundingBoxDescent-m.actualBoundingBoxAscent)/2);
      if(Number.isFinite(dx)&&Number.isFinite(dy))label.style.setProperty('transform','translate('+dx+'px,'+dy+'px)','important');
    }
  }

  const resizeObserver = new ResizeObserver(updatePlacement);

  function attach() {
    const editor = findEditor();
    const form = editor?.closest('form');
    if (attachedForm && attachedForm!==form) attachedForm.removeAttribute('data-cg-go-inset');
    if (!form) {
      ork.remove();
      chat.remove();
      min.remove();
      max.remove();
      if (button.isConnected) button.remove();
      attachedForm = null;
      if (observedForm) resizeObserver.unobserve(observedForm);
      observedForm = null;
      return;
    }

    if (attachedForm !== form || button.parentElement !== form || ork.parentElement !== form || chat.parentElement !== form || min.parentElement !== form || max.parentElement !== form) {
      // Не оборачиваем и не переносим штатные элементы ChatGPT.
      if (getComputedStyle(form).position === 'static') form.style.position = 'relative';
      form.append(button,ork,chat,min,max);
      attachedForm = form;
      if (observedForm) resizeObserver.unobserve(observedForm);
      resizeObserver.observe(form);
      observedForm = form;
    }
    updatePlacement();
  }

  function scheduleAttach() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      attach();
    });
  }

  function insertCommand(editor, command) {
    const doc=model(editor);
    if (!doc || doc.content?.[0]?.type!=='paragraph') return false;
    const mentions=[];
    function scan(n){if(n.type==='appMention') mentions.push(n);n.content?.forEach(scan);}
    scan(doc);
    if(mentions.some(target)) return !command;
    const chip=document.createElement('span');
    const icon='data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#2db7be" rx="4"/><text x="12" y="16" text-anchor="middle" font-family="Arial" font-weight="700" font-size="12" fill="white">2</text></svg>');
    for(const [key,value] of Object.entries({'app-mention-name':APP,'app-mention-display-name':APP,
      'app-mention-path':PATH,'app-mention-icon':icon,'app-mention-description':'Управление рабочим циклом',
      'app-mention-brand-color':'','data-prompt-link-href':PATH,'data-prompt-link-label':'$'+APP,
      contenteditable:'false'})) chip.setAttribute(key,value);
    chip.textContent=APP;
    editor.focus();
    const range=document.createRange();
    range.setStart(editor.querySelector('p')||editor,0);
    range.collapse(true);
    const sel=window.getSelection();
    sel.removeAllRanges();sel.addRange(range);
    const data=new DataTransfer();
    data.setData('text/html',chip.outerHTML+' '+command);
    editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    return command ? commandMatches(editor,command) : target(model(editor)?.content?.[0]?.content?.[0]);
  }
  ork.addEventListener('click',e=>{
    e.preventDefault();e.stopPropagation();
    if(busy)return;
    const editor=findEditor();
    if(!editor || !insertCommand(editor,'')) warn(ork,'орк','Не удалось подтвердить упоминание. Выбери 2-orchestrator вручную.');
  });

  const CONTROL = 'button,[role="button"],input[type="submit"]';
  const SEND_EXPLICIT = '#composer-submit-button,[data-testid="send-button"],[data-testid="composer-send-button"],[data-testid="composer-submit-button"],[data-composer-submit-button],[data-composer-send-button]';
  const SEND_LABEL = /^(?:send(?: (?:message|prompt|request))?|submit(?: (?:message|prompt|request))?|отправить(?: (?:сообщение|запрос|промпт))?)$/iu;
  const STOP_LABEL = /^(?:stop(?: (?:generating|streaming|response|generation|answer))?|cancel generation|остановить(?: (?:генерацию|ответ|выполнение|генерацию ответа))?|прекратить(?: (?:генерацию|ответ))?)$/iu;
  const labels = el => ['aria-label','title','data-tooltip','data-state-label'].map(a=>(el.getAttribute(a)||'').trim());
  const stopLike = el => /stop|cancel|voice|microphone|dictat|останов|прекрат|отмен|голос|микрофон|диктов/i.test([el.getAttribute('data-testid')||'',...labels(el)].join(' '));
  const runningControl = el => el.matches('[data-testid="stop-button"],[data-testid="composer-stop-button"]')||labels(el).some(v=>STOP_LABEL.test(v))||(el.matches(SEND_EXPLICIT)&&stopLike(el));
  const explicitSend = el => el.matches(SEND_EXPLICIT)||labels(el).some(v=>SEND_LABEL.test(v));
  const visibleControl = el => !!el && el.isConnected && !el.closest('[hidden],[aria-hidden="true"],[inert]') && el.getClientRects().length>0 && getComputedStyle(el).visibility!=='hidden' && getComputedStyle(el).display!=='none';
  // S07.1: read-only discovery; never click a candidate during discovery.
  function findModelControlCandidates(root = document) {
    const selectors = [
      'button[data-testid="model-switcher-dropdown-button"]',
      'button[data-testid="model-selector"]',
      '[role="button"][data-testid="model-switcher-dropdown-button"]',
      'button[aria-haspopup="menu"]',
      'button[aria-haspopup="listbox"]'
    ];
    const candidates = [...new Set(selectors.flatMap(selector => [...root.querySelectorAll(selector)]))];
    return candidates.filter(el => {
      const testid = el.getAttribute('data-testid') || '';
      const label = [el.getAttribute('aria-label'), el.getAttribute('title')].filter(Boolean).join(' ');
      return /^(model-switcher-dropdown-button|model-selector)$/.test(testid) ||
        /^(?:select|choose|switch|change) (?:a |the )?model\b|^(?:выбрать|сменить|переключить) модель(?=$|[\s,:])/iu.test(label);
    });
  }
  const enabledControl = el => visibleControl(el)&&!el.disabled&&!el.matches(':disabled')&&el.getAttribute('aria-disabled')!=='true';
  const presets = [[chat,'ЧАТ','Instant'],[min,'MIN','Astra с наименьшим номером · Light'],[max,'MAX','Astra 6.3 · Light']];
  const captionOf = el => {
    const raw=(el.innerText||el.textContent||'').trim();
    const parts=[raw,el.getAttribute('aria-label'),el.getAttribute('title'),...[...(el.querySelectorAll?.('span,strong,[data-label]')||[])].map(n=>n.innerText)].filter(Boolean);
    for(const part of parts){
      const s=part.replace(/\s+/g,' ').replace(/(\d),(\d)/g,'$1.$2').trim();
      const found=s.match(/(?:^|[\s·:(])(?:Astra\s*\d+(?:\.\d+)?|Instant)(?=$|[\s·,:)\-–—])/iu);
      if(found&&!/Instant\s+Pro|Astra\s*\d+(\.\d+)?\s+(?:Pro|Max|Mini)\b/iu.test(s)){
        const model=found[0].replace(/^[\s·:(]+/,'');
        return /astra/i.test(model)&&/(?:^|[\s·,])(?:Light|Л[её]гкий)$/iu.test(s)?model+' Light':model;
      }
    }
    const line=(raw||parts[0]||'').split('\n')[0].trim();
    return line.replace(/^(?:Усилие|Уровень|Reasoning effort|Thinking time)\s*[:·]?\s*/iu,'');
  };
  const family = s => s.match(/^(?:(?:Work|Работа|ChatGPT)\s*[-·:]?\s*)?Astra\s*(\d+(?:\.\d+)?)(?:\s*[-·,]?\s*(?:Light|Л[её]гкий|Standard|Стандартный|Heavy|Тяж[её]лый))?$/iu)?.[1];
  const instant = s => /^(?:(?:ChatGPT|Chat|Чат)\s*[-·:]?\s*)?Instant$/iu.test(s);
  const light = s => /^(?:Light|Л[её]гкий)$/iu.test(s);
  function choose(rows,key) {
    const choices = rows.filter(enabledControl);
    if(key==='ЧАТ')return choices.filter(e=>instant(captionOf(e)));
    if(key==='Light')return choices.filter(e=>light(captionOf(e)));
    const models=choices.filter(e=>family(captionOf(e)));
    const number=e=>family(captionOf(e));
    const lowest=Math.min(...models.map(e=>Number(number(e))));
    return models.filter(e=>key==='MAX'?number(e)==='6.3':Number(number(e))===lowest && lowest<6.3);
  }
  const one = (a,msg) => {if(a.length!==1)throw Error(msg);return a[0];};
  const effortControls=()=>[...document.querySelectorAll('button[data-testid*="effort"],button[data-testid*="thinking-time"],button[aria-haspopup]')]
    .filter(e=>enabledControl(e)&&(/effort|thinking-time/i.test(e.dataset.testid||'')||/^(?:Standard|Heavy|Light|Л[её]гкий|Стандартный|Высокий)$/iu.test(captionOf(e))||labels(e).some(s=>/^(?:thinking time|reasoning effort|время размышления|усилие)/iu.test(s))));
  const currentModel=()=>one(findModelControlCandidates().filter(enabledControl),'Не удалось определить переключатель модели');
  const menus=()=>[...document.querySelectorAll('[role="menu"],[role="listbox"],[role="dialog"],[data-radix-popper-content-wrapper],[data-radix-menu-content],[popover][data-state="open"]')].filter(visibleControl);
  async function changePreset(key) {
    const route=location.href, form=attachedForm;
    const guard=()=>{
      if(location.href!==route||!form?.isConnected||attachedForm!==form)throw Error('Чат изменился');
      if([...document.querySelectorAll(CONTROL)].some(e=>visibleControl(e)&&runningControl(e))||document.querySelector('.result-streaming,[data-is-streaming="true"]'))throw Error('Дождись окончания ответа');
      if(!findEditor()||readText(findEditor())||form.querySelector('[data-testid*="attachment"],[data-testid*="file-preview"],[data-testid*="remove-file"],[data-type="appMention"]')||[...form.querySelectorAll('input[type=file]')].some(e=>e.files?.length))throw Error('Сначала сохрани черновик или вложения');
    };
    async function waitFor(fn,msg){
      for(let i=0;i<30;i++){guard();const value=fn();if(value)return value;await delay(60);}
      throw Error(msg);
    }
    async function pick(trigger,mode){
      guard();
      const previous=new Set(menus());
      const active=()=>menus().filter(m=>!previous.has(m));
      const selector='[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="radio"],[role="option"],[role="tab"],[role="button"],[data-radix-collection-item],button';
      function rowsNow(){
        const roots=active(), id=trigger.getAttribute('aria-controls');
        const owned=id&&document.getElementById?.(id);
        if(owned&&visibleControl(owned)&&!previous.has(owned))roots.push(owned);
        const rows=[...new Set(roots.flatMap(m=>[...m.querySelectorAll(selector)]))];
        return rows.filter(e=>enabledControl(e)&&!e.closest?.('a[href]')&&!e.hasAttribute?.('data-disabled')&&!rows.some(other=>other!==e&&other.contains?.(e)&&captionOf(other)===captionOf(e)));
      }
      if(previous.size)throw Error('Сначала закрой открытое меню');
      trigger.click();
      let opened=false, seen=0, stable='', tries=0;
      for(let i=0;i<60;i++){
        await delay(65);
        guard();
        const rows=rowsNow();
        seen=Math.max(seen,rows.length);
        const signature=JSON.stringify(rows.map(captionOf));
        tries=signature===stable?tries+1:0;
        stable=signature;
        if(tries<2)continue;
        const options=choose(rows,mode);
        if(options.length>1)throw Error('Несколько вариантов '+mode);
        if(options.length===1){
          const row=options[0], name=captionOf(row);
          guard();
          row.click();
          return name;
        }
        if(opened||mode==='Light'||tries<4)continue;
        const pattern=mode==='ЧАТ'?/^(Чат|Chat|Режим чата|Chat mode)$/iu:/^(Работа|Work|Режим работы|Work mode)$/iu;
        const groups=rows.filter(e=>pattern.test(captionOf(e)));
        if(groups.length===1){
          const group=groups[0];
          opened=true;
          if(group.getAttribute('aria-expanded')==='true')continue;
          if(group.getAttribute('aria-haspopup')==='menu'&&group.dispatchEvent){
            group.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse'}));
            await delay(300);
            guard();
            if(choose(rowsNow(),mode).length||!enabledControl(group)||group.getAttribute('aria-expanded')==='true')continue;
          }
          group.click();
        }
      }
      throw Error('Нет однозначного варианта '+mode+' · пунктов '+seen+' · раздел '+(opened?'найден':'не найден'));
    }
    guard();
    const target=await pick(currentModel(),key);
    const matches=()=>findModelControlCandidates().filter(enabledControl).length===1 &&
      (key==='ЧАТ'?instant(captionOf(currentModel())):family(captionOf(currentModel()))===family(target));
    await waitFor(matches,'Модель не подтверждена');
    if(key==='ЧАТ')return target;
    const isLight=()=>/(?:^|[\s·,])(?:Light|Л[её]гкий)$/iu.test(captionOf(currentModel()))||
      (effortControls().length===1&&light(captionOf(effortControls()[0])));
    if(!isLight()){
      await waitFor(()=>effortControls().length&&!menus().length,'Модель выбрана, меню усилия недоступно');
      const effort=one(effortControls(),'Модель выбрана, переключатель Light не найден');
      await pick(effort,'Light');
      await waitFor(()=>matches()&&isLight(),'Проверь модель и Light');
    }
    return 'Astra '+family(target)+' · Light';
  }
  for(const [el,key,title] of presets){
    el.title=title;
    el.setAttribute('aria-label',key+' · '+title);
    el.addEventListener('click',async e=>{
      e.preventDefault();e.stopPropagation();
      if(busy)return;
      busy=true;el.dataset.busy='true';
      const note=document.createElement('div');
      note.setAttribute('role','status');
      note.style.cssText='position:fixed;bottom:140px;left:10%;max-width:80%;background:Canvas;color:CanvasText;padding:10px;z-index:2147483646;border:1px solid;border-radius:10px';
      try{note.textContent=key+' · '+await changePreset(key);}
      catch(err){note.textContent=key+' · '+err.message;}
      finally{busy=false;delete el.dataset.busy;}
      document.body.append(note);
      setTimeout(()=>note.remove(),5000);
    });
  }
  let sendDiagnostic={version:'1.8.6',state:'idle',controls:[],scopes:[],polls:0};
  function getSendButton(form, editor) {
    // The composer may place its action row beside, not inside, the editor form.
    // Only expand to a nearby ancestor containing the same editor; no page-wide click.
    const own=el=>el.form===form||(form.contains(el)&&el.closest('form')===form);
    const otherEditor=scope=>[...scope.querySelectorAll(EDITOR_SELECTORS.join(','))].some(el=>el!==editor&&visible(el)&&!editor.contains(el)&&!el.contains(editor));
    const near=el=>{const a=editor.getBoundingClientRect(),b=el.getBoundingClientRect();return Math.max(a.left-b.right,b.left-a.right,0)<=120&&Math.max(a.top-b.bottom,b.top-a.bottom,0)<=160;};
    const safe=el=>el!==button&&el!==ork&&el!==chat&&el!==min&&el!==max&&!el.closest('[data-turn-key],[data-final-response]')&&visibleControl(el);
    const related=[...form.elements].filter(el=>el.matches(CONTROL));
    const found=new Set();sendDiagnostic.controls=[];sendDiagnostic.scopes=[];
    const structuralLabel=v=>SEND_LABEL.test(v)||STOP_LABEL.test(v)?v:v?'[redacted]':'';
    function record(all,depth){
      sendDiagnostic.scopes.push({depth,visibleControls:all.length});
      for(const el of all){if(found.has(el))continue;found.add(el);sendDiagnostic.controls.push({depth,tag:el.localName,id:el.id||'',testid:el.getAttribute('data-testid')||'',label:structuralLabel(el.getAttribute('aria-label')||''),title:structuralLabel(el.getAttribute('title')||''),type:el.type||'',attributes:el.getAttributeNames().filter(a=>/^(?:data-|aria-)/.test(a)).slice(0,20),disabled:!enabledControl(el),stopLike:stopLike(el),explicit:explicitSend(el)});}
    }
    function select(all,allowNative){
      if(all.some(runningControl)){sendDiagnostic.reason='generation-active';return {terminal:true};}
      const eligible=all.filter(el=>!stopLike(el));
      const explicit=eligible.filter(explicitSend);
      const candidates=explicit.length?explicit:allowNative?eligible.filter(el=>own(el)&&el.type==='submit'&&el.hasAttribute('type')):[];
      if(!candidates.length)return {};
      if(candidates.length!==1){sendDiagnostic.reason='ambiguous-send-controls';return {terminal:true};}
      if(!enabledControl(candidates[0])){sendDiagnostic.reason='send-disabled';return {terminal:true};}
      sendDiagnostic.reason='send-found';return {terminal:true,button:candidates[0]};
    }
    const local=[...new Set([...form.querySelectorAll(CONTROL),...related])].filter(el=>safe(el)&&own(el));
    const groups=[local];record(local,0);let boundary=false;
    for(let depth=1,scope=form.parentElement;scope&&depth<=6&&scope!==document.body&&scope!==document.documentElement;depth++,scope=scope.parentElement){
      if(otherEditor(scope)){boundary=true;break;}
      const all=[...scope.querySelectorAll(CONTROL)].filter(el=>safe(el)&&!found.has(el)&&!el.closest('form')&&!el.form&&near(el));
      record(all,depth);groups.push(all);
    }
    if(groups.some(all=>all.some(runningControl))){sendDiagnostic.reason='generation-active';return null;}
    for(let i=0;i<groups.length;i++){const result=select(groups[i],i===0);if(result.terminal)return result.button||null;}
    sendDiagnostic.reason=boundary?'another-editor-in-scope':'no-identified-send-control';return null;
  }
  function publishSendDiagnostic(state) {
    sendDiagnostic.state=state;
    button.dataset.sendState=state;
    // Structural only: no composer text, prompts or attachment names.
    document.documentElement.setAttribute('data-cg-go-send-diagnostic',JSON.stringify(sendDiagnostic));
  }
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

  const bindingKey=()=>location.pathname.match(/\/c\/([\w-]+)\/?$/)?.[1];
  const routePattern=/^[\p{L}\d_.-]{1,80} https:\/\/app\.notion\.com\/p\/[a-f0-9]{32}$/iu;
  function resolveCommand(event,command){
    const chat=bindingKey();
    if(!chat){if(event.shiftKey)throw Error('Сначала открой сохранённый чат');return command;}
    const key='cg-orch-route:'+chat;
    const route=localStorage.getItem(key)||'';
    if(event.shiftKey){
      const raw=prompt('ID задачи и ссылка https://app.notion.com/p/… через пробел. Пусто - снять привязку.',route);
      if(raw===null)return null;
      const value=raw.trim();
      if(value&&!routePattern.test(value))throw Error('Проверь ID и ссылку на журнал');
      if(value)localStorage.setItem(key,value);else localStorage.removeItem(key);
      return null;
    }
    if(route&&!routePattern.test(route))throw Error('Проверь привязку через Shift + го');
    return route ? command+' '+route : command;
  }
  function bindSend(button, baseCommand, caption = baseCommand) {
    button.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      let command;
      try{command=resolveCommand(event,baseCommand);}catch(e){return warn(button,caption,e.message);}
      if(!command)return;
      button.dataset.goCommand=command;
      sendDiagnostic={version:'1.8.6',state:'idle',controls:[],scopes:[],polls:0,command:caption};
      const editor = findEditor();
      const form = editor?.closest('form');
      if (!editor || !form) {publishSendDiagnostic('editor-not-found');return warn(button, caption, 'Поле ввода не найдено');}
      if (readText(editor) || model(editor)?.content?.length!==1 || model(editor).content[0].content?.length) {publishSendDiagnostic('draft-present');return warn(button, caption, 'В поле уже есть черновик. Он не изменён.');}
      busy = true;
      button.dataset.busy = 'true';
      const initialRoute=location.pathname;
      let attempted=false,activeEditor=editor,activeForm=form,userEdited=false;
      const markUserEdit=e=>{if(e.isTrusted&&(e.target===activeEditor||activeEditor.contains(e.target)))userEdited=true;};
      try {
        const inserted=insertCommand(editor, command);
        sendDiagnostic.insertedShape=textShape(editor);
        if(!inserted){publishSendDiagnostic('insert-mismatch');return warn(button, caption, 'Не подтверждено упоминание 2-orchestrator. Отправка отменена.');}
        document.addEventListener('input',markUserEdit,true);
        publishSendDiagnostic('waiting-native');
        let failure='native-not-found';
        for (let i=0;i<40;i++) {
          await delay(100);sendDiagnostic.polls=i+1;
          if(location.pathname!==initialRoute){failure='route-changed';break;}
          if(userEdited){failure='user-edited';break;}
          if(!activeForm.isConnected||!activeEditor.isConnected){
            const replacement=findEditor(), replacementForm=replacement?.closest('form');
            if(!replacementForm||!commandMatches(replacement,command)){failure='editor-replaced';break;}
            activeEditor=replacement;activeForm=replacementForm;
          }
          sendDiagnostic.currentShape=textShape(activeEditor);
          if(!commandMatches(activeEditor,command)){failure='editor-changed';break;}
          const send=getSendButton(activeForm,activeEditor);
          if(!send)continue;
          document.dispatchEvent(new CustomEvent('cg-go-send-intent'));
          attempted=true;publishSendDiagnostic('clicked');send.click();break;
        }
        if(!attempted){publishSendDiagnostic(failure);return warn(button,caption,'Команда не отправлена автоматически. Проверь поле ввода.');}
        // A dispatched click is not confirmation. Never automatically click twice.
        for(let i=0;i<50;i++){
          await delay(100);
          const current=activeEditor.isConnected?activeEditor:findEditor();
          if(current&&readText(current)===''){publishSendDiagnostic('editor-cleared');return;}
          if(current&&!commandMatches(current,command))break;
        }
        publishSendDiagnostic('unconfirmed');warn(button,caption,'Отправка не подтверждена; повтор заблокирован. Проверь поле ввода.');
      } finally {
        document.removeEventListener('input',markUserEdit,true);
        busy = false;
        delete button.dataset.busy;
      }
    });
  }
  bindSend(button, GO_PROMPT, 'го');

  const mutationObserver = new MutationObserver(() => {
    // Во время генерации ответа DOM часто меняется. Не сканируем чат без нужды.
    if (!attachedForm?.isConnected || !button.isConnected || !ork.isConnected || !chat.isConnected || !min.isConnected || !max.isConnected) scheduleAttach();
  });
  mutationObserver.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', updatePlacement, { passive: true });
  document.addEventListener('scroll', updatePlacement, true);
  scheduleAttach();
})();
