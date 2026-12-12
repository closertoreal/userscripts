// ==UserScript==
// @name         ChatGPT: кнопки «го» и «next»
// @namespace    https://chatgpt.com/
// @version      1.7.3
// @description  Кнопки «го» и «next» слева от поля ввода, адаптивное положение и отправка одним нажатием.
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
  const NEXT_ID = 'tm-chatgpt-next-button';
  const STYLE_ID = 'tm-chatgpt-go-style';
  // Exact terminal strings are consumed by auto-next and tab-status. No plugin detection required.
  const RULES = `Продолжи текущую задачу с последней проверенной точки, соблюдая согласованные границы и правила активного оркестратора (если он используется). Выполни доступную работу, не повторяй готовое и не ограничивайся планом. Перед окончанием сохрани результат и, если работа не закончена, чекпоинт: что сделано и проверено, что осталось, где артефакты и следующий шаг. Не останавливайся из-за промежуточного итога.
Только при полном выполнении, проверке и выдаче результата последней отдельной строкой без оформления напиши:
ЗАДАЧА ПОЛНОСТЬЮ ЗАВЕРШЕНА. РЕЗУЛЬТАТ ПОЛУЧЕН.
Только если после всей независимой работы необходимо действие пользователя, укажи какое и почему, затем последней отдельной строкой без оформления напиши:
ТРЕБУЕТСЯ ДЕЙСТВИЕ ПОЛЬЗОВАТЕЛЯ.
Не изменяй маркеры, не используй их одновременно или при иных состояниях.`;
  const GO_PROMPT = `го\n\n${RULES}`;
  const NEXT_PROMPT = `Продолжи выполнение текущей незавершённой задачи.\n\n${RULES}`;
  const EDITOR_SELECTORS = [
    '[data-composer-input] [contenteditable="true"]',
    '#prompt-textarea[contenteditable="true"]',
    'form[data-type="unified-composer"] [contenteditable="true"]',
    'textarea[name="prompt-textarea"]'
  ];

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${ID}, #${NEXT_ID} {
        all: initial !important;
        box-sizing: border-box !important; position:absolute !important; z-index:25 !important;
        left:-62px !important; bottom:9px !important;
        width:52px !important; min-width:52px !important; max-width:52px !important;
        height:36px !important; min-height:36px !important; max-height:36px !important;
        display:flex !important; align-items:center !important; justify-content:center !important;
        flex:none !important; margin:0 !important; padding:0 !important;
        border:0 !important; border-radius:9px !important;
        background:transparent !important; color:var(--text-primary,CanvasText) !important;
        font:550 13px/1 system-ui,sans-serif !important;
        white-space:nowrap !important; text-align:center !important; cursor:pointer !important;
        user-select:none !important; transition:background .15s ease !important;
      }
      #${ID} > .tm-go-label, #${NEXT_ID} > .tm-go-label {
        all:initial !important; display:block !important; flex:none !important;
        font:inherit !important; color:inherit !important; white-space:nowrap !important;
        text-align:center !important; margin:0 !important; padding:0 !important;
      }
      #${ID}::before, #${ID}::after, #${NEXT_ID}::before, #${NEXT_ID}::after {content:none !important;}
      #${NEXT_ID} {left:-120px !important;}
      #${ID}:hover,#${NEXT_ID}:hover {background:color-mix(in srgb, currentColor 8%, transparent) !important;}
      #${ID}:active,#${NEXT_ID}:active {background:color-mix(in srgb, currentColor 14%, transparent) !important;}
      @media(prefers-reduced-motion:reduce){#${ID},#${NEXT_ID}{transition:none !important;}}
      #${ID}:focus-visible, #${NEXT_ID}:focus-visible {outline:2px solid currentColor !important;outline-offset:2px !important;}
      #${NEXT_ID}[data-placement="stacked"] {left:-62px !important;bottom:51px !important;}
      #${ID}[data-placement="above"], #${NEXT_ID}[data-placement="above"] {left:0 !important;top:-44px !important;bottom:auto !important;}
      #${NEXT_ID}[data-placement="above"] {left:58px !important;}
      #${ID}[data-busy="true"], #${NEXT_ID}[data-busy="true"] {cursor:wait !important;opacity:.75 !important;}
      #${ID}[data-warning="true"],#${NEXT_ID}[data-warning="true"] {background:color-mix(in srgb,#D97706 15%,transparent) !important;}
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  let attachedForm = null;
  let observedForm = null;
  let scheduled = false;
  let busy = false;
  const warningTimers = new Map();
  const titleFor = command => `Отправить отдельное сообщение «${command}»`;
  function makeButton(id, command) {
    const button = document.createElement('button');
    button.id = id;
    button.type = 'button';
    const label = document.createElement('span');
    label.className = 'tm-go-label';
    label.textContent = command;
    button.appendChild(label);
    button.title = titleFor(command);
    button.setAttribute('aria-label', `Отправить сообщение «${command}»`);
    return button;
  }
  const button = makeButton(ID, 'го');
  const nextButton = makeButton(NEXT_ID, 'next');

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
    if (!attachedForm || !button.isConnected || !nextButton.isConnected) return;
    const r = attachedForm.getBoundingClientRect();
    // Проверяем фактическое свободное место слева, а не ширину экрана.
    // Это учитывает открытую боковую панель и изменение размеров чата.
    button.dataset.placement = r.left >= 70 ? 'left' : 'above';
    nextButton.dataset.placement = r.left >= 128 ? 'left' : r.left >= 70 ? 'stacked' : 'above';
  }

  const resizeObserver = new ResizeObserver(updatePlacement);

  function attach() {
    const editor = findEditor();
    const form = editor?.closest('form');
    if (!form) {
      if (button.isConnected) button.remove();
      if (nextButton.isConnected) nextButton.remove();
      attachedForm = null;
      if (observedForm) resizeObserver.unobserve(observedForm);
      observedForm = null;
      return;
    }

    if (attachedForm !== form || button.parentElement !== form || nextButton.parentElement !== form) {
      // Не оборачиваем и не переносим штатные элементы ChatGPT.
      // Добавляем только две кнопки внутри самой формы.
      if (getComputedStyle(form).position === 'static') form.style.position = 'relative';
      form.appendChild(button);
      form.appendChild(nextButton);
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
    editor.focus();
    if ('value' in editor) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      if (setter) setter.call(editor, command);
      else editor.value = command;
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, data: command, inputType: 'insertText' }));
      return readText(editor) === command;
    }

    // execCommand генерирует события редактирования, понятные ProseMirror.
    let inserted = false;
    try { inserted = document.execCommand('insertText', false, command); } catch (_) { /* fallback below */ }
    if (!inserted || readText(editor) !== command) {
      editor.textContent = command;
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, data: command, inputType: 'insertText' }));
    }
    return readText(editor) === command;
  }

  const SEND_EXPLICIT = 'button[data-testid="send-button"],button[data-testid="composer-send-button"],button[data-testid="composer-submit-button"],button[data-composer-submit-button],button[aria-label="Send" i],button[aria-label="Send prompt" i],button[aria-label="Send message" i],button[aria-label="Отправить" i],button[aria-label="Отправить сообщение" i],button[aria-label="Отправить запрос" i],button[title="Send" i],button[title="Отправить" i]';
  const stopLike = el => /stop|cancel|voice|microphone|dictat|останов|прекрат|отмен|голос|микрофон|диктов/i.test(['data-testid','aria-label','title','data-tooltip','data-state-label'].map(a=>el.getAttribute(a)||'').join(' '));
  const visibleControl = el => !!el && el.isConnected && !el.closest('[hidden],[aria-hidden="true"]') && el.getClientRects().length>0 && getComputedStyle(el).visibility!=='hidden' && getComputedStyle(el).display!=='none';
  const enabledControl = el => visibleControl(el)&&!el.disabled&&!el.matches(':disabled')&&el.getAttribute('aria-disabled')!=='true';
  let sendDiagnostic={version:'1.7.3',state:'idle',controls:[]};
  function getSendButton(form) {
    // Include native controls associated with the form through the HTML form attribute.
    const scope=form.closest('[data-type="unified-composer"],#composer-background,#composer')||form;
    const all=[...new Set([...form.querySelectorAll('button'),...Array.from(form.elements).filter(el=>el.localName==='button'),...scope.querySelectorAll(SEND_EXPLICIT+',#composer-submit-button')])].filter(el=>el!==button&&el!==nextButton&&visibleControl(el));
    const structuralLabel=v=>/^(?:send|submit|stop|cancel|voice|microphone|dictat|отправ|останов|прекрат|отмен|голос|микрофон|диктов)[a-zа-яё -]{0,40}$/iu.test(v||'')?v:v?'[redacted]':'';
    sendDiagnostic.controls=all.map(el=>({id:el.id||'',testid:el.getAttribute('data-testid')||'',label:structuralLabel(el.getAttribute('aria-label')),title:structuralLabel(el.getAttribute('title')),type:el.type,disabled:!enabledControl(el),stopLike:stopLike(el)}));
    if(all.some(el=>stopLike(el)&&(el.id==='composer-submit-button'||el.matches('[data-testid="stop-button"]')||/stop|останов|прекрат/i.test(el.getAttribute('aria-label')||''))))return null;
    const eligible=all.filter(el=>!stopLike(el));
    const explicit=eligible.filter(el=>el.matches(SEND_EXPLICIT));
    if(explicit.length)return explicit.length===1&&enabledControl(explicit[0])?explicit[0]:null;
    const native=eligible.filter(el=>el.id==='composer-submit-button'||(el.type==='submit'&&el.form===form&&el.hasAttribute('type')));
    return native.length===1&&enabledControl(native[0])?native[0]:null;
  }
  function publishSendDiagnostic(state) {
    sendDiagnostic.state=state;
    for(const b of [button,nextButton])b.dataset.sendState=state;
    // Structural only: no composer text, prompts or attachment names.
    document.documentElement.setAttribute('data-cg-go-send-diagnostic',JSON.stringify(sendDiagnostic));
  }
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

  function bindSend(button, command, caption = command) {
    button.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;

      const editor = findEditor();
      const form = editor?.closest('form');
      if (!editor || !form) return warn(button, caption, 'Поле ввода не найдено');
      if (readText(editor)) return warn(button, caption, 'В поле уже есть черновик. Он не изменён.');

      busy = true;
      button.dataset.busy = 'true';
      try {
        if (!insertCommand(editor, command)) return warn(button, caption, `Не удалось вставить текст команды «${caption}»`);

        publishSendDiagnostic('waiting-native');
        const initialRoute=location.pathname;
        let attempted=false,activeEditor=editor,activeForm=form;
        for (let i=0;i<40;i++) {
          await delay(100);
          if(location.pathname!==initialRoute)break;
          if(!activeForm.isConnected||!activeEditor.isConnected){
            const replacement=findEditor(), replacementForm=replacement?.closest('form');
            if(!replacementForm||readText(replacement)!==command)break;
            activeEditor=replacement;activeForm=replacementForm;
          }
          if(readText(activeEditor)!==command)break;
          const send=getSendButton(activeForm);
          if(!send)continue;
          // Notify tracking modules immediately before the single native click.
          document.dispatchEvent(new CustomEvent('cg-go-send-intent'));
          attempted=true;publishSendDiagnostic('clicked');send.click();break;
        }
        if(!attempted){publishSendDiagnostic('native-not-found');return warn(button,caption,`Текст команды «${caption}» вставлен. Штатная отправка недоступна.`);}
        // A dispatched click is not confirmation. Never automatically click twice.
        for(let i=0;i<50;i++){
          await delay(100);
          const current=activeEditor.isConnected?activeEditor:findEditor();
          if(current&&readText(current)===''){publishSendDiagnostic('editor-cleared');return;}
          if(current&&readText(current)!==command)break;
        }
        publishSendDiagnostic('unconfirmed');warn(button,caption,'Отправка не подтверждена; повтор заблокирован. Проверь поле ввода.');
      } finally {
        busy = false;
        delete button.dataset.busy;
      }
    });
  }
  bindSend(button, GO_PROMPT, 'го');
  bindSend(nextButton, NEXT_PROMPT, 'next');

  const mutationObserver = new MutationObserver(() => {
    // Во время генерации ответа DOM часто меняется. Не сканируем чат без нужды.
    if (!attachedForm?.isConnected || !button.isConnected || !nextButton.isConnected) scheduleAttach();
  });
  mutationObserver.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', updatePlacement, { passive: true });
  document.addEventListener('scroll', updatePlacement, true);
  scheduleAttach();
})();
