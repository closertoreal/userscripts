const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('chatgpt_go.user.js','utf8');
const fn=source.slice(source.indexOf('  async function changePreset(key) {'),source.indexOf('  for(const [el,key,title] of presets){'));
class Element {
 constructor(kind,attrs={},text=''){this.kind=kind;this.attrs=attrs;this.innerText=text;this.children=[];this.isConnected=true;}
 getAttribute(k){return this.attrs[k]??null}
 querySelectorAll(s){
  const match=e=>s==='[role="menu"][data-state="open"]'?e.kind==='menu':
   s.includes('Select ChatGPT model')?e.kind==='trigger'&&s.includes(e.attrs['aria-label']):
   s.includes('Select model')?e.kind==='row'&&s.includes(e.attrs['aria-label']):
   s==='[role="menuitemradio"]'?e.kind==='option':
   s.includes('data-reasoning-slider')?e.kind==='power':false;
  return this.children.flatMap(e=>[...(match(e)?[e]:[]),...e.querySelectorAll(s)]);
 }
 querySelector(s){return this.querySelectorAll(s)[0]||null}
 click(){this.onClick?.()}
 focus(){document.activeElement=this}
 contains(e){return e===this}
 dispatchEvent(e){this.onKey?.(e)}
}
let document;
async function run(lang,from,to,scenario='normal'){
 const names={chat:'6.2 Sol',min:'6.1 Terra',max:'6.3 Astra'},eff={chat:'none',min:'low',max:'low'};
 let model=from,power=eff[from],menu=null,opens=0;
 const root=new Element('root'),t=new Element('trigger'),form={isConnected:true},editor=new Element('editor');
 editor.closest=()=>form;
 document={activeElement:null,querySelectorAll:s=>root.querySelectorAll(s),querySelector:s=>scenario==='stream'?{}:null};
 const render=()=>{t.innerText=model==='chat'?'Instant':names[model]+' '+power;t.attrs['data-selected-reasoning-effort']=power;t.attrs['aria-expanded']=String(!!menu)};
 t.attrs['aria-label']=lang==='en'?'Select ChatGPT model':'Выбрать модель ChatGPT';
 root.children.push(t);
 const dismiss=()=>{root.children=root.children.filter(x=>x!==menu);menu=null;render()};
 editor.onKey=e=>{if(e.type==='pointerdown'&&menu)dismiss()};
 t.onClick=()=>{if(menu){if(scenario!=='stubborn')dismiss();return}
  opens++;menu=new Element('menu');root.children.push(menu);
  const row=new Element('row',{'aria-label':lang==='en'?'Select model':'Выбрать модель'},names[model]);menu.children.push(row);
  row.onClick=()=>{for(const [k,n] of Object.entries(names)){
   if(scenario==='missing'&&k===to)continue;
   const o=new Element('option',{'aria-checked':String(k===model)},'GPT-'+n);
   o.onClick=()=>{model=k;power=k==='chat'?'none':'medium';row.innerText=n;render()};menu.children.push(o);
  }};
  const p=new Element('power');menu.children.push(p);
  p.onKey=e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;const a=['none','low','medium','high','xhigh','max'];power=a[a.indexOf(power)+(e.key==='ArrowRight'?1:-1)]??power;render()};
  render();
 };
 render();
 const ctx={document,location:{href:'https://chatgpt.com/c/test'},attachedForm:form,CONTROL:'control',
  visibleControl:()=>false,runningControl:()=>false,usable:()=>true,panelText:e=>e?.innerText||'',
  delay:ms=>new Promise(r=>setTimeout(r,Math.min(ms,1))),findEditor:()=>editor,
  KeyboardEvent:class{constructor(type,o){this.type=type;Object.assign(this,o)}},PointerEvent:class{constructor(type,o){this.type=type;Object.assign(this,o)}},MouseEvent:class{constructor(type,o){this.type=type;Object.assign(this,o)}},Date};
 const change=vm.runInNewContext(fn+';changePreset',ctx);
 if(scenario==='stream'||scenario==='missing'){await assert.rejects(change(to==='chat'?'ЧАТ':to.toUpperCase()));assert.equal(menu,null);return}
 try { await change(to==='chat'?'ЧАТ':to.toUpperCase()); } catch(e) {console.error({lang,from,to,scenario,model,power,menu:!!menu,opens});throw e;}
 assert.equal(model,to);assert.equal(power,eff[to]);assert.equal(menu,null);assert.equal(document.activeElement,editor);
 if(from===to)assert.equal(opens,from==='chat'?1:0);
}
(async()=>{for(const lang of ['en','ru'])for(const a of ['chat','min','max'])for(const b of ['chat','min','max'])await run(lang,a,b);
 for(const to of ['chat','min','max'])await run('en',to==='chat'?'max':'chat',to,'stubborn');
 await run('en','chat','max','stream');await run('en','chat','max','missing');
 console.log('PASS 18/18 simulated transitions + 3 stubborn menus + 2 negative cases');
})().catch(e=>{console.error(e);process.exitCode=1});

