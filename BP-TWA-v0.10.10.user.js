// ==UserScript==
// @name Blood Pact Tactical War Assistant
// @namespace blood-pact-local
// @version 0.10.10
// @description Tactical war assistant for Torn City - faction monitoring, hospital timers and bounty protection.
// @match https://www.torn.com/*
// @grant GM_getValue
// @grant GM_setValue
// @grant GM_xmlhttpRequest
// @connect api.torn.com
// @connect ffscouter.com
// @run-at document-end
// ==/UserScript==
(async () => {
'use strict';
let diagnosticStage='startup';
try {
if(window.top!==window.self) return;
if(document.getElementById('bptwa')) { console.debug('BP-TWA: existing panel detected'); return; }
// Universal desktop / PDA compatibility layer.
const pda=typeof window.PDA_httpGet==='function'||typeof PDA_httpGet==='function'||typeof window.flutter_inappwebview?.callHandler==='function';
const mobile=pda||matchMedia('(pointer: coarse)').matches||innerWidth<=600;
const visible=()=>!mobile||!document.hidden;
const gmRead=typeof GM_getValue==='function'?GM_getValue:null;
const gmWrite=typeof GM_setValue==='function'?GM_setValue:null;
const read=(k,d)=>{try{return gmRead?gmRead(pda?'bptwa:'+k:k,d):JSON.parse(localStorage.getItem('bptwa:'+k)??'null')??d;}catch{return d;}};
const write=(k,v)=>{try{if(gmWrite)gmWrite(pda?'bptwa:'+k:k,v);else localStorage.setItem('bptwa:'+k,JSON.stringify(v));}catch(e){console.warn('BP-TWA: storage unavailable');}};
const gmHttp=typeof GM_xmlhttpRequest==='function'?GM_xmlhttpRequest:null;
function http(o){
 const get=typeof PDA_httpGet==='function'?PDA_httpGet:window.PDA_httpGet;
 if(!pda||typeof get!=='function'){if(gmHttp)return gmHttp(o);o.onerror?.();return;}
 let done=false;const finish=(cb,v)=>{if(done)return;done=true;clearTimeout(timer);cb?.(v);};
 const timer=setTimeout(()=>finish(o.ontimeout),o.timeout||15000);
 Promise.resolve().then(()=>get(o.url,o.headers||{})).then(r=>{
 if(!r||!Number.isFinite(Number(r.status)))throw Error('Invalid HTTP response');
 finish(o.onload,{status:Number(r.status),responseText:typeof r.responseText==='string'?r.responseText:JSON.stringify(r.responseText),responseHeaders:typeof r.responseHeaders==='string'?r.responseHeaders:Object.entries(r.responseHeaders||{}).map(([k,v])=>k+': '+v).join('\n')});
 }).catch(()=>finish(o.onerror));
}
// Client-side closed beta gate; not a security boundary.
const BETA_FACTION_NAME='Blood Pact';
const BETA_FACTION_ID=''; // Optional: pin the verified numeric faction ID before distribution.
const API_LIMIT=40;let requestTimes=[],retryAfter=0,slowUntil=0;
function pruneBudget(){const now=Date.now();requestTimes=requestTimes.filter(t=>now-t<60000);}
function pauseAPI(){retryAfter=Math.max(retryAfter,Date.now()+60000);slowUntil=retryAfter+300000;}
function request(path,k){return new Promise((resolve,reject)=>{pruneBudget();const now=Date.now();if(now<retryAfter||requestTimes.length>=API_LIMIT){reject(Error('Local API budget / cooldown'));return;}requestTimes.push(now);http({method:'GET',url:'https://api.torn.com/v2/'+path,headers:{Authorization:'ApiKey '+k,Accept:'application/json'},timeout:15000,onload:r=>{try{if(r.status===429)pauseAPI();const d=JSON.parse(r.responseText);if(Number(d.error?.code)===5)pauseAPI();if(d.error)throw Error('API error '+d.error.code+': '+d.error.error);if(r.status!==200)throw Error('HTTP '+r.status);resolve(d);}catch(e){reject(e);}},onerror:()=>{slowUntil=Date.now()+300000;reject(Error('Network error'));},ontimeout:()=>{slowUntil=Date.now()+300000;reject(Error('Request timeout'));}});});}
async function verifyMembership(k){const d=await request('faction/basic',k);const b=d.basic??d.faction??d;const id=String(b.id??'');if(!/^[1-9]\d*$/.test(id)||typeof b.name!=='string')throw Error('Unexpected faction response.');return {id,name:b.name,respect:b.respect??null,allowed:BETA_FACTION_ID?id===BETA_FACTION_ID:b.name.trim().toLowerCase()===BETA_FACTION_NAME.toLowerCase()};}

function betaGate(initialKey){return new Promise(resolve=>{
 const h=document.createElement('div');h.id='bptwa';h.style.cssText='position:fixed;right:12px;bottom:56px;z-index:99999';document.body.append(h);
 const r=h.attachShadow({mode:'open'});const box=document.createElement('section');box.style.cssText='width:min(330px,90vw);background:#171719;color:#fff;border:1px solid #a32636;border-radius:9px;padding:18px;font:14px/1.5 Arial,sans-serif;box-shadow:0 4px 20px #0008';r.append(box);
 const add=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;box.append(n);return n;};
 add('h3','BLOOD PACT • CLOSED BETA').style.color='#ff6575';add('h4','MEMBERSHIP VERIFICATION').style.color='#ff7373';const msg=add('p','Enter your own Torn API key to verify Blood Pact membership.');msg.setAttribute('role','status');add('p','v0.10.10 • '+(pda?'Torn PDA native HTTP':'Desktop HTTP'));
 const input=add('input','');input.type='password';input.placeholder='Your Torn API key';input.autocomplete='off';input.value=typeof initialKey==='string'?initialKey:'';input.style.cssText='width:100%;padding:8px;background:#252529;color:white;border:1px solid #98505a;box-sizing:border-box';
 const save=add('button','Save key / verify');save.style.cssText='margin-top:8px;padding:8px;background:#79232e;color:white;border:1px solid #98505a;cursor:pointer';save.type='button';
 const retry=add('button','Retry');retry.type='button';retry.style.cssText=save.style.cssText;
 let busy=false;async function submit(){if(busy)return;const k=input.value.trim();if(!k){msg.textContent='Enter your Torn API key first.';return;}busy=true;save.disabled=retry.disabled=input.disabled=true;msg.textContent='Verifying membership…';try{const result=await verifyMembership(k);if(!result.allowed){msg.textContent='ACCESS DENIED — Blood Pact members only.';return;}write('key',k);if(read('key','')!==k){msg.textContent='Membership verified, but key storage failed. Please retry.';return;}h.remove();resolve({key:k,membership:result});}catch(e){msg.textContent=e.message||'Verification failed.';}finally{busy=false;save.disabled=retry.disabled=input.disabled=false;}}
 save.addEventListener('click',submit);retry.addEventListener('click',submit);input.addEventListener('keydown',e=>{if(e.key==='Enter')submit();});if(initialKey)submit();
});}
diagnosticStage='membership verification';
const verified=await betaGate(read('key',''));
const betaKey=verified.key;
let betaMembership=verified.membership;
let betaVerifiedAt=Date.now();
// Local-only inventory guidance, activated by an explicit shortcut.
function medicalGuide(){
 if(location.pathname!=='/item.php'||!new URLSearchParams(location.search).has('bp-medical'))return;
 const url=new URL(location.href);url.searchParams.delete('bp-medical');history.replaceState(history.state,'',url.pathname+url.search+url.hash);
 const style=document.createElement('style');style.textContent=`.bp-medical-guide{outline:3px solid #ff5368!important;outline-offset:2px;box-shadow:0 0 12px #ff5368!important;animation:bp-medical-pulse 1.2s ease-in-out infinite alternate}@keyframes bp-medical-pulse{to{outline-color:#ffb1b9;box-shadow:0 0 4px #ff5368!important}}@media(prefers-reduced-motion:reduce){.bp-medical-guide{animation:none}}`;document.head.append(style);
 let scrolled=false, timer, observer, quickScrolled=null;
 const notice=document.createElement('div');notice.setAttribute('role','status');notice.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99998;background:#382027;color:#fff;border:1px solid #ff5368;border-radius:6px;padding:8px 14px;font:13px Arial,sans-serif;pointer-events:none';notice.hidden=true;document.body.append(notice);
 const visible=n=>n.getClientRects().length>0;
 const unmark=n=>{if(marked.delete(n))n.classList.remove('bp-medical-guide');};
 const marked=new Set();
 const mark=n=>{if(n&&!marked.has(n)){marked.add(n);n.classList.add('bp-medical-guide');}};
 const scan=()=>{
 const quick=[...document.querySelectorAll('.w3b-qi-tile[data-id="1363"]')].find(visible);
 if(quick){
 for(const n of marked)if(n!==quick)unmark(n);
 mark(quick);
 const count=quick.querySelector('.w3b-qi-count')?.textContent.trim()||'Unknown';
 const disabled=quick.getAttribute('aria-disabled')==='true'||/^\s*[×x]?\s*0\s*$/.test(count);
 const cooldown=quick.querySelector('.w3b-qi-timer')?.textContent.trim();
 const message='Ipecac Syrup | Stock: '+count+(disabled?' | UNAVAILABLE': ' | Click manually')+(cooldown?' | '+cooldown:'');
 if(notice.textContent!==message)notice.textContent=message;
 notice.hidden=false;
 if(quickScrolled!==quick){quickScrolled=quick;quick.scrollIntoView({block:'center',behavior:'auto'});}
 return;
 }
 notice.hidden=true;
 if(quickScrolled){unmark(quickScrolled);quickScrolled=null;scrolled=false;}
 const tab=document.querySelector('a.medical-category-icon[href="#medical-items"]');
 const area=document.getElementById('medical-items');
 const selected=tab?.closest('li')?.classList.contains('ui-tabs-active');
 if(!selected){mark(tab);return;}
 if(tab&&marked.has(tab)){tab.classList.remove('bp-medical-guide');marked.delete(tab);}
 if(!area)return;
 const name=[...area.querySelectorAll('span,a,div,h3,h4,strong')].find(n=>n.children.length===0&&/^ipecac syrup$/i.test(n.textContent.trim())&&visible(n));
 if(!name)return;
 mark(name);
 const row=name.closest('li,tr,[data-item-id],.item-wrap,.item-cont');
 if(row){mark(row);const use=[...row.querySelectorAll('button,a,input[type=button]')].find(n=>visible(n)&&/^use$/i.test((n.value||n.textContent||n.title||'').trim()));mark(use);}
 if(!scrolled){scrolled=true;name.scrollIntoView({block:'center',behavior:'auto'});}
 };
 observer=new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(scan,100);});observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','aria-hidden','aria-disabled','hidden'],characterData:true});scan();
 setTimeout(()=>{observer.disconnect();clearTimeout(timer);for(const n of marked)n.classList.remove('bp-medical-guide');style.remove();notice.remove();},120000);
}
medicalGuide();
let key=betaKey, active=read('warMode',false), busy=false, members=[], me=null, updated=0, error='', alerted=new Set();
const el=(tag,text,parent)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(parent)parent.append(n);return n;};
diagnosticStage='dashboard creation';
const host=el('div','',document.body);host.id='bptwa';host.style.cssText='all:initial;position:fixed;inset:0;pointer-events:none;z-index:99999';
const root=host.attachShadow({mode:'open'});
const css=el('style','',root);css.textContent=`
:host{color-scheme:dark} *{box-sizing:border-box} section{pointer-events:auto;line-height:1.45;letter-spacing:normal;text-align:left} h3,h4,p{margin:0 0 8px;line-height:1.4} h3{font-size:16px} h4{font-size:14px} button,input,select{font:inherit;line-height:1.35;color:#fff} input,select{background:#252529} input::placeholder{color:#bbb} button{color:#fff} button:hover{filter:brightness(1.25)} button:focus-visible,a:focus-visible{outline:2px solid #ffc66d} [hidden]{display:none!important} a{text-decoration:none} a:hover{text-decoration:underline} .bp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;margin:10px 0} .bp-tile{background:#202024;border:1px solid #39343b;border-radius:8px;padding:10px;min-width:0;overflow-wrap:anywhere} .bp-label{font-size:11px;color:#b9b5bf;letter-spacing:.35px} .bp-value{font-size:21px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.3;margin-top:4px} .bp-timer{font-size:clamp(22px,6cqw,34px);font-weight:700;font-variant-numeric:tabular-nums;text-align:center;color:#ffc66d;margin:6px 0} .bp-caption{font-size:11px;color:#aaa} .bp-match{display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:center;margin:14px 0;font-weight:700;font-size:15px} .bp-match>*{min-width:0;overflow-wrap:anywhere} .bp-heading{font-size:17px;font-weight:800;line-height:1.35;margin:5px 0 12px} .bp-meta{font-size:12px;color:#bbb;margin:8px 0} .bp-scorebar{display:flex;height:7px;border-radius:8px;overflow:hidden;background:#39343b;margin:8px 0} nav button{flex:1 1 auto;font-size:11px!important} section{container-type:inline-size} 
`;
if(mobile)css.textContent+=` .bp-mobile{max-height:calc(100dvh - 16px)!important;padding:8px!important;font-size:13px!important;overflow-wrap:anywhere} .bp-mobile button,.bp-mobile a{min-height:44px!important;touch-action:manipulation} .bp-mobile a{display:inline-flex;align-items:center} .bp-mobile input:not([type=checkbox]):not([type=range]),.bp-mobile select{font-size:16px!important;max-width:100%;min-height:36px} .bp-mobile input[type=checkbox]{width:20px;height:20px;flex-shrink:0} .bp-mobile .bp-grid{grid-template-columns:repeat(2,minmax(0,1fr))} .bp-mobile nav button{font-size:11px!important} .bp-mobile section{max-width:100%} .bp-mobile summary{min-height:44px} `;
if(mobile)css.textContent+=` .bp-mobile{container-type:normal;line-height:1.3;overscroll-behavior:contain} .bp-mobile>div:first-child,.bp-mobile>nav{flex-shrink:0} .bp-mobile>nav{grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:3px!important;margin-bottom:5px!important;padding-bottom:4px} .bp-mobile>nav button{min-height:40px!important;padding:3px 1px!important;font-size:10px!important} .bp-mobile button{padding:4px 6px!important;margin:1px!important} .bp-mobile .bp-grid{gap:5px;margin:6px 0} .bp-mobile .bp-tile{padding:6px} .bp-mobile .bp-value{font-size:18px;margin-top:2px} .bp-mobile .bp-faction-status .bp-grid,.bp-mobile .bp-snapshot .bp-grid{grid-template-columns:repeat(4,minmax(0,1fr))} .bp-mobile .bp-faction-status .bp-label,.bp-mobile .bp-snapshot .bp-label{font-size:10px;letter-spacing:0} .bp-mobile .bp-enemy-row{padding:4px 0!important;line-height:1.35} .bp-mobile .bp-enemy-row>a{min-height:36px!important} .bp-mobile .bp-enemy-row>button{min-height:40px!important} .bp-mobile .bp-nuclear-link{display:block!important;padding:7px!important;margin:4px 0!important;box-shadow:none!important} .bp-mobile .bp-nuclear-link>div:first-child{font-size:25px!important;margin-bottom:2px!important} .bp-mobile .bp-nuclear-link>div:nth-child(2){font-size:17px!important} .bp-mobile summary{min-height:40px} @media(max-width:340px){.bp-mobile .bp-faction-status .bp-grid,.bp-mobile .bp-snapshot .bp-grid{grid-template-columns:repeat(2,minmax(0,1fr))}} `;
const panel=el('section','',root);
panel.style.cssText='position:fixed;right:12px;bottom:12px;width:min(350px,calc(100vw - 24px));box-sizing:border-box;max-height:calc(100vh - 16px);overflow:hidden;display:flex;flex-direction:column;z-index:99999;background:#171719;color:#eee;border:1px solid #a32636;border-radius:9px;padding:12px;font:13px Arial,sans-serif;box-shadow:0 4px 20px #0008';
const head=el('div','',panel);head.style.cssText='display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-weight:bold;color:#ff6575;margin-bottom:10px;cursor:move;touch-action:none;user-select:none';const brand=el('div','',head);brand.style.cssText='flex:1;min-width:120px';el('div','BLOOD PACT',brand).style.cssText='font-size:17px;letter-spacing:1px';el('div','TACTICAL WAR ASSISTANT · 0.10.10',brand).style.cssText='font-size:9px;color:#aaa';
const button=(label,fn,parent=panel)=>{const b=el('button',label,parent);b.type='button';b.style.cssText='background:#382027;color:white;border:1px solid #98505a;border-radius:4px;padding:5px;margin:2px;cursor:pointer;min-height:28px';b.onclick=fn;return b;};
const body=el('div','',panel);body.style.cssText='flex:1;min-height:0;overflow:auto'+(mobile?';overscroll-behavior:contain;touch-action:pan-y;-webkit-overflow-scrolling:touch':'');
let collapsed=mobile?read('mobileCollapsed',true)!==false:false;const sizeKey='panelSize';
function applySize(){if(mobile){panel.hidden=collapsed;panel.style.width='calc(100% - 16px)';panel.style.height='min(88dvh, 780px)';panel.style.resize='none';return;}const s=read(sizeKey,{w:350,h:440});panel.style.width=Math.min(innerWidth,Math.max(240,Number(s.w)||350))+'px';panel.style.height=collapsed?'auto':Math.min(innerHeight,Math.max(180,Number(s.h)||440))+'px';panel.style.resize=collapsed?'none':'both';}
applySize();const collapseButton=button(mobile?'🩸 BP':'− / +',()=>{collapsed=!collapsed;body.hidden=collapsed;body.style.display=collapsed?'none':'';toolbar.style.display=collapsed?'none':'flex';if(mobile){write('mobileCollapsed',collapsed);launcher.hidden=!collapsed;collapseButton.textContent='Close';}applySize();clampPanel();},head);
// Movable panel: drag only the header, never its buttons.
const positionKey = 'panelPosition';
let drag = null;
function place(x,y) {
  const r = panel.getBoundingClientRect();
  panel.style.right = 'auto'; panel.style.bottom = 'auto';
  panel.style.left = Math.max(0, Math.min(x, innerWidth-r.width))+'px';
  panel.style.top = Math.max(0, Math.min(y, innerHeight-r.height))+'px';
}
function clampPanel(){if(mobile){panel.style.left='auto';panel.style.top='auto';panel.style.right='8px';panel.style.bottom='max(8px, env(safe-area-inset-bottom))';return;}const r=panel.getBoundingClientRect();place(r.left,r.top);}
function savePosition(){const r=panel.getBoundingClientRect();write(positionKey,{x:r.left,y:r.top});}
function resetPosition(){if(mobile){clampPanel();return;}write(positionKey,null);panel.style.left='auto';panel.style.top='auto';panel.style.right='12px';panel.style.bottom='56px';clampPanel();}
head.title='Drag to move the panel';
head.addEventListener('pointerdown',e=>{
  if(mobile||e.button!==0 || e.target.closest('button,a,input'))return;
  const r=panel.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX-r.left,y:e.clientY-r.top};
  head.setPointerCapture(e.pointerId);e.preventDefault();
});
head.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)place(e.clientX-drag.x,e.clientY-drag.y);});
function endDrag(e){if(drag?.id!==e.pointerId)return;drag=null;savePosition();}
head.addEventListener('pointerup',endDrag);head.addEventListener('pointercancel',endDrag);head.addEventListener('lostpointercapture',endDrag);

const saved=read(positionKey,null);
if(!mobile && saved && Number.isFinite(saved.x) && Number.isFinite(saved.y))place(saved.x,saved.y);else resetPosition();
window.addEventListener('resize',()=>{applySize();clampPanel();});
let sizeTimer;let lastW=panel.offsetWidth,lastH=panel.offsetHeight;
if(!mobile&&typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{clampPanel();const w=panel.offsetWidth,h=panel.offsetHeight;if(!collapsed&&(w!==lastW||h!==lastH)){lastW=w;lastH=h;clearTimeout(sizeTimer);sizeTimer=setTimeout(()=>{if(!collapsed)write(sizeKey,{w:panel.offsetWidth,h:panel.offsetHeight});},250);}}).observe(panel);

const tabs=el('nav','',mobile?panel:body);if(mobile)panel.insertBefore(tabs,body);tabs.style.cssText='display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;border-bottom:1px solid #78313c;margin-bottom:8px';
const pages={}, tabButtons={};let selected=read('selectedTab','Overview');
function selectTab(name){selected=name;write('selectedTab',name);for(const n of Object.keys(pages)){pages[n].hidden=n!==name;tabButtons[n].style.background=n===name?'#79232e':'#252529';}body.scrollTop=0;if(name==='War Log')renderLog();}
for(const name of ['Overview','Faction','Enemies','Protection','Bounty','War Log','Settings']){tabButtons[name]=button(name.toUpperCase(),()=>selectTab(name),tabs);tabButtons[name].style.cssText='min-width:0;margin:0;padding:7px 2px;font-size:10px;overflow-wrap:anywhere;color:#fff;border:1px solid #98505a;border-radius:4px;cursor:pointer';pages[name]=el('div','',body);}
const controls=el('div','',pages.Settings);
const toolbar=el('div','',panel);panel.insertBefore(toolbar,body);toolbar.style.cssText='display:flex;align-items:center;gap:6px;flex-shrink:0;margin-bottom:6px';
const mode=button('',()=>{active=!active;radarSince.clear();write('warMode',active);updateMode();render();refresh();},toolbar);
function updateMode(){mode.textContent='WAR MODE: '+(active?'ON':'OFF');mode.style.background=active?'#a32636':'#353539';mode.style.fontWeight='bold';mode.style.flex='1';mode.style.padding='9px';mode.setAttribute('aria-pressed',String(active));mode.title=active?'Automatic refresh every 10 seconds':'Automatic refresh every 60 seconds';}
updateMode();
const launcher=button('🩸 BP',()=>{if(mobile&&collapsed)collapseButton.click();},root);
launcher.hidden=!mobile||!collapsed;
if(mobile){
 launcher.setAttribute('aria-label','Open Blood Pact tactical dashboard');
 launcher.style.cssText='position:fixed;z-index:100000;pointer-events:auto;width:58px;height:58px;border-radius:50%;border:1px solid #ff6575;background:#761c2c;color:white;font:bold 14px Arial,sans-serif;box-shadow:0 3px 12px #0009;touch-action:none;user-select:none;padding:0';
 const position=()=>{const p=read('mobileLauncherPosition',null);const x=p&&Number.isFinite(p.x)?p.x:innerWidth-74;const y=p&&Number.isFinite(p.y)?p.y:innerHeight-100;launcher.style.left=Math.max(8,Math.min(x,innerWidth-66))+'px';launcher.style.top=Math.max(8,Math.min(y,innerHeight-66))+'px';};
 position();window.addEventListener('resize',position);
 let moving=null,suppress=false;
 launcher.addEventListener('pointerdown',e=>{if(!e.isPrimary)return;const r=launcher.getBoundingClientRect();moving={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,drag:false};launcher.setPointerCapture(e.pointerId);});
 launcher.addEventListener('pointermove',e=>{if(!moving||moving.id!==e.pointerId)return;const dx=e.clientX-moving.x,dy=e.clientY-moving.y;if(Math.hypot(dx,dy)>7)moving.drag=true;if(moving.drag){launcher.style.left=Math.max(8,Math.min(moving.left+dx,innerWidth-66))+'px';launcher.style.top=Math.max(8,Math.min(moving.top+dy,innerHeight-66))+'px';}});
 const finish=e=>{if(!moving||moving.id!==e.pointerId)return;if(moving.drag){const r=launcher.getBoundingClientRect();write('mobileLauncherPosition',{x:r.left,y:r.top});suppress=true;setTimeout(()=>suppress=false,400);}moving=null;};
 launcher.addEventListener('pointerup',finish);launcher.addEventListener('pointercancel',finish);launcher.addEventListener('click',e=>{if(suppress){e.stopImmediatePropagation();e.preventDefault();}},true);
 body.hidden=collapsed;toolbar.style.display=collapsed?'none':'flex';head.style.cursor='default';head.style.touchAction='auto';head.style.marginBottom='4px';collapseButton.textContent='Close';panel.classList.add('bp-mobile');clampPanel();
}

let panic=false;
const panicButton=button('PANIC: OFF',()=>{panic=!panic;panicButton.textContent='PANIC: '+(panic?'ON':'OFF');panicButton.setAttribute('aria-pressed',String(panic));panicButton.style.background=panic?'#a32636':'#353539';render();if(panic)selectTab('Protection');},toolbar);panicButton.setAttribute('aria-pressed','false');
button('API settings',()=>{const v=prompt('Torn API key (Limited Access recommended). Stored locally. Empty input removes key.',key);if(v===null)return;write('key',v.trim());location.reload();},controls);
button('Refresh',()=>refresh(),controls);button('Reset position',resetPosition,controls);button('Reset size',()=>{write(sizeKey,{w:350,h:440});applySize();clampPanel();},controls);
el('p',mobile?'Mobile layout active • monitoring pauses when page is hidden. Keys are stored locally; PDA storage is not a secure vault.':'Desktop layout active',pages.Settings);
el('p','War Mode: enemies 5s, allies / own / score 15s, chain 10s. Adaptive slowdown and 40 requests/min local budget. Normal mode: 60s.',pages.Settings);
// Local Web Audio alerts; no network calls or game actions.
const audioPrefs=Object.assign({enabled:true,critical:true,high:true,ally:false,war:true,volume:35,easy:true,favorable:true,even:false,watch:true,quiet:true,maxRatio:1.2,repeat:60,travelThreat:true,travelTarget:true,travelAlly:false},read('audioPrefs',{}));
Object.assign(audioPrefs,{offVolume:audioPrefs.offVolume??audioPrefs.volume,defVolume:audioPrefs.defVolume??75,infoVolume:audioPrefs.infoVolume??50,h300:audioPrefs.h300??false,h60:audioPrefs.h60??true,h15:audioPrefs.h15??true,hRelease:audioPrefs.hRelease??true});
let audioContext=null, audioPending=null, audioPlayingUntil=0;
const audioBox=el('div','',pages.Settings);audioBox.style.cssText='border:1px solid #78313c;border-radius:8px;padding:10px;margin:10px 0';
el('h4','AUDIO ALERTS',audioBox);
const audioStatus=el('p','Click Enable / test audio after opening Torn.',audioBox);audioStatus.className='bp-caption';
function saveAudio(){write('audioPrefs',audioPrefs);}
async function unlockAudio(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Web Audio unavailable');if(!audioContext)audioContext=new C();await audioContext.resume();audioPending=null;audioStatus.textContent=audioContext.state==='running'?'Audio ready':'Audio blocked — click Enable / test audio';return audioContext.state==='running';}catch(e){audioStatus.textContent='Audio unavailable: '+e.message;return false;}}
const patterns={critical:[880,880,1100],high:[660,880],ally:[440],war:[440,660,880,1100],easy:[523,784,1047],favorable:[523,784],even:[392,523],watch:[587,880,1175]};
Object.assign(patterns,{high:[310,310],critical:[520,920,520,920],watch:[1100,700,1400],war:[180,240,360,480],h300:[440,440,440],h60:[440,440,440],h15:[600,600,600],hRelease:[440,660,880],travelThreat:[260,520,260],travelTarget:[740,980],travelAlly:[440,550]});
function playAudio(kind,test=false){if(!test&&(!active||!audioPrefs.enabled||!audioPrefs[kind]))return;if(!audioContext||audioContext.state!=='running'){audioStatus.textContent='Audio locked — click Enable / test audio';return;}const notes=patterns[kind];if(!notes)return;const defensive=['high','critical','travelThreat'].includes(kind),offensive=['easy','favorable','even','watch','travelTarget'].includes(kind);const vol=audioPrefs[defensive?'defVolume':offensive?'offVolume':'infoVolume'];const duration=kind==='critical'?.38:kind==='high'?.32:.18;const spacing=duration+.04;const start=audioContext.currentTime+.02;notes.forEach((hz,i)=>{const o=audioContext.createOscillator(),g=audioContext.createGain(),t=start+i*spacing;o.type=defensive?'triangle':kind==='war'?'triangle':'sine';o.frequency.setValueAtTime(hz,t);if(kind==='critical')o.frequency.linearRampToValueAtTime(i%2?520:920,t+duration);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(Math.max(0,Math.min(100,Number(vol)||0))*.002,t+.025);g.gain.linearRampToValueAtTime(0,t+duration-.01);o.connect(g);g.connect(audioContext.destination);o.start(t);o.stop(t+duration);o.onended=()=>{o.disconnect();g.disconnect();};});audioPlayingUntil=start+notes.length*spacing;}

for(const [k,label] of [['enabled','Enable alerts (War Mode only)'],['critical','Critical threat'],['high','High threat'],['ally','Ally leaves hospital'],['war','War started'],['easy','Easy target available'],['favorable','Favorable target available'],['even','Even match available'],['watch','Watched target available'],['quiet','Quiet mode while hospitalized or traveling'],['h300','Personal hospital: 5 minutes'],['h60','Personal hospital: 60 seconds'],['h15','Personal hospital: 15 seconds'],['hRelease','Personal hospital: release confirmed'],['travelThreat','Travel: dangerous enemy possible return'],['travelTarget','Travel: suitable target possible return'],['travelAlly','Travel: ally possible return']]){const l=el('label','',audioBox);l.style.cssText='display:flex;align-items:center;gap:6px;margin:5px 0';const c=el('input','',l);c.type='checkbox';c.checked=!!audioPrefs[k];c.onchange=()=>{audioPrefs[k]=c.checked;saveAudio();if(k==='enabled'&&c.checked)unlockAudio();};el('span',label,l);if(k!=='enabled'&&k!=='quiet')button('Test',async()=>{if(await unlockAudio())playAudio(k,true);},l);}
for(const [k,label] of [['offVolume','Offensive volume'],['defVolume','Defensive volume'],['infoVolume','Informational volume']]){const l=el('label',label+': '+audioPrefs[k]+'%',audioBox);const v=el('input','',audioBox);v.type='range';v.min=0;v.max=100;v.value=audioPrefs[k];v.style.width='100%';v.oninput=()=>{audioPrefs[k]=Number(v.value);l.textContent=label+': '+v.value+'%';saveAudio();};}button('Enable / test audio',async()=>{if(await unlockAudio())playAudio('high',true);},audioBox);
// Coalesce simultaneous events into the highest-priority enabled sound.
function queueAudio(kind){if(!active||!audioPrefs.enabled||!audioPrefs[kind])return;const priority={even:1,favorable:2,easy:3,watch:4,ally:5,h300:5,h60:6,h15:7,hRelease:7,high:8,critical:10,war:9,travelThreat:8,travelTarget:3,travelAlly:2};if(!audioPending||priority[kind]>priority[audioPending])audioPending=kind;}
function flushAudio(){if(!active){audioPending=null;return;}if(audioPending&&audioContext?.state==='running'&&audioContext.currentTime>=audioPlayingUntil){const k=audioPending;audioPending=null;playAudio(k);}}
panel.addEventListener('click',()=>{if(audioPrefs.enabled&&(!audioContext||audioContext.state!=='running'))unlockAudio();});
let observedWar=null;
function checkWarAudio(){if(warError)return;if(!war){observedWar=null;return;}const id=war.id+':'+war.start;const started=war.start<=Date.now()/1000;if(observedWar?.id===id&&!observedWar.started&&started){queueAudio('war');logEvent('System','RANKED WAR STARTED',war.name);}observedWar={id,started};}
let warLog=read('warEventLog',[]);if(!Array.isArray(warLog))warLog=[];warLog=warLog.slice(0,2000);
const logPage=pages['War Log'];el('h3','WAR EVENT LOG',logPage);const logFilter=el('select','',logPage);for(const type of ['All events','Threats','Targets','Faction','Personal','System','Travel']){const o=el('option',type,logFilter);o.value=type;}logFilter.onchange=renderLog;
button('Export CSV',()=>{const csv=v=>'"'+String(v??'').replace(/^[=+@\-]/,"'$&").replace(/"/g,'""')+'"';const rows=[['Detected at (UTC)','Category','Event','Details'],...warLog.map(e=>[new Date(e.at).toISOString(),e.type,e.title,e.detail])];const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(csv).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='BP-TWA-war-log.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},logPage);
button('Clear log',()=>{if(confirm('Clear all saved war events?')){warLog=[];write('warEventLog',warLog);renderLog();}},logPage);const logView=el('div','',logPage);
function renderLog(){logView.replaceChildren();const rows=warLog.filter(e=>logFilter.value==='All events'||e.type===logFilter.value);el('p',rows.length+' events • latest 200 shown • CSV includes all saved events',logView).className='bp-caption';for(const e of rows.slice(0,200)){const row=el('div','',logView);row.style.cssText='border-top:1px solid #39343b;padding:7px 0';el('div',e.title+' • '+new Date(e.at).toLocaleTimeString(),row).style.color=({Threats:'#ff7373',Targets:'#83d9a1',Faction:'#ffc66d',Personal:'#82baff',System:'#ffc66d'})[e.type]||'#fff';el('div',e.detail,row);}}
function logEvent(type,title,detail){if(!active)return;warLog.unshift({at:Date.now(),type,title,detail:String(detail??'')});warLog=warLog.slice(0,2000);write('warEventLog',warLog);if(selected==='War Log')renderLog();}
renderLog();
let hospitalToken='',hospitalPrevious=Infinity;let hospitalFired=new Set();
function checkPersonalHospital(){if(!active||!me||error||!updated||Date.now()-updated>90000)return;const st=state(me.status);if(st!=='Hospital'){if(hospitalToken&&st==='Okay'){logEvent('Personal','HOSPITAL RELEASE CONFIRMED','You are available again');queueAudio('hRelease');}hospitalToken='';hospitalPrevious=Infinity;hospitalFired.clear();return;}const until=Number(me.status.until);if(!until)return;const token=String(me.id)+':'+until;const r=Math.max(0,until-Date.now()/1000);if(token!==hospitalToken){hospitalToken=token;hospitalPrevious=Infinity;hospitalFired.clear();logEvent('Personal','HOSPITALIZED','Estimated release: '+new Date(until*1000).toLocaleString());}for(const [seconds,k] of [[15,'h15'],[60,'h60'],[300,'h300']]){if(r>0&&r<=seconds&&hospitalPrevious>seconds&&!hospitalFired.has(k)){hospitalFired.add(k);logEvent('Personal','HOSPITAL RELEASE APPROACHING',seconds+' seconds threshold');queueAudio(k);}}hospitalPrevious=r;}
const factionStatus=el('div','',pages.Overview);factionStatus.className='bp-faction-status';const warView=el('div','',pages.Overview);pages.Overview.prepend(warView);warView.style.cssText='border:1px solid #78313c;border-radius:10px;padding:14px;margin-bottom:12px;background:#1c1b20';const quickActions=el('div','',pages.Overview);quickActions.style.cssText='border:1px solid #78313c;border-radius:10px;padding:10px;margin-bottom:12px;background:#1c1b20';el('h4','QUICK EMERGENCY ACTIONS',quickActions);const quickGrid=el('div','',quickActions);quickGrid.className='bp-grid';quickGrid.style.margin='0';for(const [label,path,color] of [['IPECAC SYRUP','item.php?bp-medical=1','#922638'],['QUICK TRAVEL','travelagency.php','#23436a']]){const cell=el('div','',quickGrid);const a=quickLink(cell,label,path);a.style.background=color;a.style.margin='0';a.style.display='flex';a.style.alignItems='center';a.style.justifyContent='center';a.style.overflowWrap='anywhere';a.style.minHeight='48px';if(label==='IPECAC SYRUP'){const n=el('div','Stock unknown',cell);n.id='bp-stock';n.style.cssText='text-align:center;font-size:12px;margin-top:5px;font-weight:bold';}}const cjDetails=el('details','',quickActions);cjDetails.open=read('cjExpanded',false);cjDetails.ontoggle=()=>write('cjExpanded',cjDetails.open);el('summary','☢ THE NUCLEAR OPTION',cjDetails).style.cssText='cursor:pointer;color:#fcd34d;font-weight:bold;padding:8px 0';const cjBox=el('div','',cjDetails);cjBox.style.cssText='margin-top:12px;border-top:1px solid #78313c;padding-top:10px;text-align:center';el('div','WHEN EVERYTHING ELSE FAILS...',cjBox).style.cssText='font-size:10px;color:#bbb;letter-spacing:1px';const cjLink=quickLink(cjBox,'','profiles.php?XID=35899');cjLink.target=mobile?'_self':'_blank';cjLink.rel='noopener noreferrer';cjLink.className='bp-nuclear-link';cjLink.title='Some problems require strategy. Others require CJ.';cjLink.style.cssText='display:block;background:linear-gradient(135deg,#64131e,#a32330);color:#fff;border:1px solid #e8b94d;border-radius:9px;padding:12px;text-align:center;margin:8px 0;text-decoration:none;box-shadow:0 0 12px #b92b3e';el('div','☢\uFE0E',cjLink).style.cssText='font-size:38px;line-height:1.1;color:#fcd34d;margin-bottom:5px;font-family:Arial,sans-serif';el('div','CALL CJ!!',cjLink).style.cssText='font-size:21px;font-weight:900;letter-spacing:1px;color:#fff';el('div','DEPLOY THE NUCLEAR OPTION',cjLink).style.cssText='font-size:10px;font-weight:bold;color:#fcd34d;margin-top:4px';el('div','Not a fair fight. That\'s the point.',cjBox).style.cssText='font-size:11px;color:#bbb';if(!mobile&&typeof cjLink.animate==='function'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)cjLink.animate([{boxShadow:'0 0 5px #a32330'},{boxShadow:'0 0 15px #e8b94d'},{boxShadow:'0 0 5px #a32330'}],{duration:2400,iterations:Infinity});quickActions.hidden=!active;const snapshot=el('div','',pages.Overview);snapshot.className='bp-snapshot';// Overview order: warView, factionStatus, quickActions, snapshot.
const apiStatus=el('div','',pages.Overview);apiStatus.style.cssText='border:1px solid #78313c;border-radius:8px;padding:8px;margin:8px 0;font-size:12px';function renderAPIStatus(){pruneBudget();const now=Date.now(),paused=now<retryAfter,limited=requestTimes.length>=API_LIMIT,slow=now<slowUntil;apiStatus.textContent='API STATUS • '+(paused?'COOLDOWN '+Math.ceil((retryAfter-now)/1000)+'s':limited?'BUDGET WAIT':slow?'SLOW MODE':'NORMAL')+' • '+requestTimes.length+' / '+API_LIMIT+' requests/min (this instance)'+(active?' • Enemy refresh '+(slow?10:5)+'s':'')+(active&&(!enemyUpdated||now-enemyUpdated>20000||enemyError||paused)?' • ENEMY DATA STALE / UNAVAILABLE':'');apiStatus.style.color=paused||limited||slow?'#ffc66d':'#83d9a1';}const status=el('div','',pages.Overview);button('Refresh',()=>refresh(),pages.Overview);pages.Overview.append(apiStatus);
// Read only the already rendered Quick Items tile; retain a timestamped last observation.
function updateMedicalStock(){
 const tile=document.querySelector('.w3b-qi-tile[data-id="1363"]');
 const raw=tile?.querySelector('.w3b-qi-count')?.textContent.trim();
 const match=raw?.match(/^[×x]?\s*([0-9]+)$/);
 let record=read('medicalStockObservation',null);
 if(match){const count=Number(match[1]);record={count,at:Date.now()};write('medicalStockObservation',record);}
 const n=root.getElementById('bp-stock');if(!n)return;
 if(!record||!Number.isSafeInteger(record.count)||record.count<0){n.textContent='Stock unknown';n.style.color='#aaa';return;}
 const count=record.count;const live=!!match;
 n.textContent=(count===0?'OUT OF STOCK':count<=5?'Low stock: '+count:'In stock: '+count)+(live?'':' (last seen)');
 n.style.color=live?(count===0?'#ff7373':count<=5?'#ffc66d':'#83d9a1'):'#aaa';
 n.title='Quick Items observation: '+new Date(record.at).toLocaleString();
}
updateMedicalStock();setInterval(()=>{if(visible()&&(!mobile||!collapsed))updateMedicalStock();},mobile?5000:2000);
const filter=el('input','',pages.Faction);filter.placeholder='Search member...';filter.type='search';filter.style.cssText='width:100%;box-sizing:border-box;background:#252529;color:#eee;border:1px solid #78313c;padding:6px';
const stateFilter=el('select','',pages.Faction);stateFilter.style.cssText='background:#252529;color:#eee;margin:6px 0;padding:5px';for(const name of ['All','Okay','Hospital','Traveling','Abroad','Other']){const o=el('option',name,stateFilter);o.value=name;}
const list=el('div','',pages.Faction), protection=el('div','',pages.Protection);filter.oninput=stateFilter.onchange=()=>render();
const defense=el('div','',pages.Bounty);
const defenseControls=el('div','',defense);el('h3','FACTION & BOUNTY PROTECTION',defenseControls);
const defenseSearch=el('input','',defenseControls);defenseSearch.type='search';defenseSearch.placeholder='Search ally...';
const defenseFilter=el('select','',defenseControls);for(const n of ['Priority only','All members','Available','Hospital','Release ≤5m']){el('option',n,defenseFilter).value=n;}
const budget=el('div','',defenseControls);budget.className='bp-grid';
const amountBox=el('label','Reward per bounty ($)',budget);const amount=el('input','',amountBox);amount.type='number';amount.min='0';amount.step='1';amount.value=String(read('defenseReward',100000));
const countBox=el('label','Bounties per selected ally',budget);const quantity=el('input','',countBox);quantity.type='number';quantity.min='1';quantity.step='1';quantity.value=String(read('defenseQuantity',1));
for(const x of [defenseSearch,defenseFilter,amount,quantity])x.style.cssText='width:100%;box-sizing:border-box;background:#252529;color:#eee;border:1px solid #78313c;padding:6px;margin:4px 0';
const budgetResult=el('p','',defenseControls), defenseRows=el('div','',defense);const chosen=new Set();
defenseSearch.oninput=defenseFilter.onchange=()=>renderDefense();amount.oninput=quantity.oninput=()=>{write('defenseReward',amount.value);write('defenseQuantity',quantity.value);renderBudget();};
el('h3','Enemy Intelligence',pages.Enemies);
let manualId=String(read('enemyFactionId','')), auto=true, war=null, warError='', warChecked=0, enemyId=auto?'':manualId, enemies=[], enemyUpdated=0, enemyError='', events=[];
const enemyInput=el('input','',pages.Enemies);enemyInput.placeholder='Enemy faction ID';enemyInput.value=manualId;enemyInput.inputMode='numeric';
button('Set faction',()=>{const v=enemyInput.value.trim();if(v&&!/^[1-9]\d{0,9}$/.test(v)){enemyError='Enter a valid numeric faction ID.';renderEnemies();return;}manualId=v;auto=false;clearFF();enemyId=v;write('enemyFactionId',v);enemies=[];events=[];enemyUpdated=0;enemyError='';renderEnemies();renderWar();refresh();},pages.Enemies);
button('Automatic detection',()=>{auto=true;write('autoWar',true);warChecked=0;setTarget('');renderEnemies();renderWar();refresh();},pages.Enemies);
const enemySearch=el('input','',pages.Enemies);enemySearch.placeholder='Search enemy...';enemySearch.type='search';enemySearch.oninput=()=>renderEnemies();
for(const i of [enemyInput,enemySearch])i.style.cssText='width:100%;box-sizing:border-box;background:#252529;color:#eee;border:1px solid #78313c;padding:6px;margin:4px 0';
const targetFilter=el('select','',pages.Enemies);for(const n of ['All enemies','All targets','Easy','Favorable','Even','Watchlist','Hospital targets'])el('option',n,targetFilter).value=n;targetFilter.onchange=()=>renderEnemies();
const watched=new Set(read('targetWatchlist',[]).map(String)), targetLast=new Map();let latestOpportunity=null;
for(const [k,label,min,max,step] of [['maxRatio','Maximum target stat ratio',0.25,1.2,0.05],['repeat','Repeat interval per target (seconds)',30,300,30]]){const l=el('label',label,audioBox);const n=el('input','',l);n.type='number';n.min=min;n.max=max;n.step=step;n.value=audioPrefs[k];n.onchange=()=>{audioPrefs[k]=Math.max(min,Math.min(max,Number(n.value)||min));n.value=audioPrefs[k];saveAudio();renderSnapshot();renderEnemies();};}
function targetClass(m){const v=estimate(m);if(!v||!(ownStats>0))return '';const q=v/ownStats;return q<.5?'easy':q<.8?'favorable':q<=1.2?'even':'';}
function eligible(m){return !!targetClass(m)&&estimate(m)/ownStats<=audioPrefs.maxRatio;}
function targetMatch(m){const f=targetFilter.value;if(f==='All enemies')return true;if(f==='Watchlist')return watched.has(String(m.id));if(f==='Hospital targets')return eligible(m)&&state(m.status)==='Hospital';return eligible(m)&&state(m.status)==='Okay'&&(f==='All targets'||targetClass(m)===f.toLowerCase());}
function opportunity(m){const id=String(m.id),kind=targetClass(m),watch=watched.has(id);if(!eligible(m)&&!watch)return;if(!active)return;logEvent('Targets',watch?'WATCHED TARGET AVAILABLE':(kind||'TARGET').toUpperCase()+' AVAILABLE',String(m.name||id)+' • '+(estimate(m)?compact(estimate(m)):'Unknown stats'));const now=Date.now();if(now-(targetLast.get(id)||0)<audioPrefs.repeat*1000)return;targetLast.set(id,now);latestOpportunity={id,name:String(m.name||id),kind:kind||'watched',at:now};if(audioPrefs.quiet&&(!me||state(me.status)!=='Okay'))return;if(watch&&audioPrefs.watch)queueAudio('watch');else if(eligible(m))queueAudio(kind);}
function attackLink(parent,m){if(!/^\d+$/.test(String(m.id)))return;const a=el('a','ATTACK',parent);a.href='https://www.torn.com/loader.php?sid=attack&user2ID='+encodeURIComponent(m.id);a.target=mobile?'_self':'_blank';a.rel='noopener noreferrer';a.style.cssText='color:#83d9a1;margin-left:8px;font-weight:bold';}
const enemyView=el('div','',pages.Enemies);
let ffKey=read('ffKey',''), ownStats=Number(read('ownStats',0)), threshold=Number(read('threatThreshold',2)), ffCache=new Map(), ffBusy=false, ffAt=0, ffError='', ffGeneration=0;
let manualStats=ownStats, liveStats=null, statsAt=0, statsError='', statsGeneration=0, statsBusy=false;
const colors=['#83d9a1','#facc15','#fb923c','#ff7373'];
const tiers=['LOW','MEDIUM','HIGH','CRITICAL'];
function estimate(m){const v=ffCache.get(String(m.id));return v>0?v:null;}
function threat(m){const v=estimate(m);if(!v||!(ownStats>0))return -1;const r=v/ownStats;return r<1?0:r<2?1:r<5?2:3;}
function compact(v){return new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:2}).format(v);}
function clearFF(){ffGeneration++;ffCache.clear();ffAt=0;ffError='';}
const ffSettings=el('div','',pages.Settings);el('h3','FFScouter',ffSettings);
el('p','The separately configured FFScouter key and enemy player IDs are sent to ffscouter.com. Premium travel mode also sends traveling ally IDs. Your own stats are stored locally.',ffSettings);
const ffInput=el('input','',ffSettings);ffInput.type='password';ffInput.placeholder='Registered FFScouter key';ffInput.value=ffKey;
const ownInput=el('input','',ffSettings);ownInput.type='number';ownInput.min='1';ownInput.placeholder='Your total battle stats';ownInput.value=ownStats||'';
el('p','Manual total (fallback only if automatic sync is unavailable)',ffSettings);ffSettings.append(ownInput);
const thSelect=el('select','',ffSettings);for(const [i,t] of tiers.entries()){const o=el('option','Alert threshold: '+t,thSelect);o.value=i;}thSelect.value=String(threshold);
for(const i of [ffInput,ownInput,thSelect])i.style.cssText='width:100%;background:#252529;color:#eee;border:1px solid #78313c;padding:8px;margin:4px 0';
const ffMsg=el('p','',ffSettings);
button('Save FFScouter settings',()=>{const v=Number(ownInput.value);if(ownInput.value&&(!Number.isFinite(v)||v<=0)){ffMsg.textContent='Enter a positive total.';return;}ffKey=ffInput.value.trim();manualStats=v;ownStats=liveStats?.total??manualStats;threshold=Number(thSelect.value);write('ffKey',ffKey);write('ownStats',manualStats);write('threatThreshold',threshold);clearFF();ffMsg.textContent='Saved locally.';renderEnemies();refreshFF();},ffSettings);
const sortFF=el('select','',pages.Enemies);pages.Enemies.insertBefore(sortFF,enemyView);for(const [v,t] of [['status','Sort: availability'],['high','Sort: strongest first'],['low','Sort: weakest first']]){const o=el('option',t,sortFF);o.value=v;}sortFF.onchange=renderEnemies;
button('Refresh estimates',()=>refreshFF(true),pages.Enemies);
function ffRequest(ids,k){return new Promise((resolve,reject)=>http({method:'GET',url:'https://ffscouter.com/api/v1/get-stats?'+new URLSearchParams({key:k,targets:ids.join(',')}),timeout:15000,onload:r=>{try{if(r.status!==200)throw Error('FFScouter HTTP '+r.status);const d=JSON.parse(r.responseText);if(!Array.isArray(d))throw Error('FFScouter rejected request or returned unexpected data');resolve(d);}catch(e){reject(e);}},onerror:()=>reject(Error('FFScouter network error')),ontimeout:()=>reject(Error('FFScouter timeout'))}));}
async function refreshFF(force=false){if(!ffKey||!enemies.length||ffBusy||Date.now()-ffAt<(force?30000:300000))return;ffBusy=true;ffAt=Date.now();const gen=ffGeneration,k=ffKey,target=enemyId;try{const ids=[...new Set(enemies.map(m=>String(m.id)).filter(x=>/^\d+$/.test(x)))];const next=new Map();for(let i=0;i<ids.length;i+=100){const batch=ids.slice(i,i+100);const rows=await ffRequest(batch,k);for(const r of rows){const v=Number(r.bs_estimate);if(batch.includes(String(r.player_id))&&Number.isFinite(v)&&v>0)next.set(String(r.player_id),v);}}if(gen===ffGeneration&&target===enemyId){ffCache=next;ffError='';}}catch(e){if(gen===ffGeneration&&target===enemyId){ffCache.clear();ffError=e.message;}}finally{ffBusy=false;renderEnemies();renderProtection();renderSnapshot();}}
function enemySort(a,b){if(sortFF.value==='status')return Number(state(b.status)==='Okay')-Number(state(a.status)==='Okay');const x=estimate(a),y=estimate(b);if(x===null)return y===null?0:1;if(y===null)return -1;return sortFF.value==='high'?y-x:x-y;}
function renderEnemies(){enemyView.replaceChildren();el('p',auto?'Detection: AUTOMATIC':'Detection: MANUAL',enemyView);if(auto){if(warError)el('p',warError,enemyView).style.color='#ff7373';else if(!warChecked)el('p','Checking ranked war...',enemyView);else if(!war)el('p','NO ACTIVE WAR',enemyView);else {const scheduled=war.start>Date.now()/1000;const n=el('p',(scheduled?'WAR SCHEDULED':'WAR ACTIVE')+' — '+war.name,enemyView);if(scheduled){n.dataset.until=war.start;n.dataset.prefix='WAR SCHEDULED — '+war.name+' • starts in';}}}if(enemyError)el('p',enemyError,enemyView).style.color='#ff7373';if(!enemyId){el('p',auto?'Waiting for an active ranked war.':'Set the opposing faction ID to begin.',enemyView);return;}el('p',enemyUpdated?'Last enemy refresh: '+new Date(enemyUpdated).toLocaleTimeString():'Waiting for enemy data...',enemyView);el('p',!ffKey?'FFScouter: configure in Settings':ffError||('FFScouter: '+ffCache.size+' estimates • '+(ownStats?'Your stats: '+compact(ownStats):'Set your total stats in Settings')),enemyView);const tg=el('div','',enemyView);tg.className='bp-grid';for(const [i,t] of [...tiers,'UNKNOWN'].entries())tile(tg,t,enemies.filter(m=>threat(m)===(i===4?-1:i)).length,colors[i]);el('h4','Recent alerts',enemyView);if(!events.length)el('p','No changes detected yet.',enemyView);for(const e of events.slice(0,20)){const n=el('div',e,enemyView);n.style.color='#ffc66d';}el('h4','Enemy roster ('+enemies.length+')',enemyView);for(const m of [...enemies].sort(targetFilter.value==='All enemies'?enemySort:(a,b)=>(estimate(a)??Infinity)-(estimate(b)??Infinity))){if(!targetMatch(m)||!String(m.name||m.id).toLowerCase().includes(enemySearch.value.toLowerCase()))continue;const row=el('div','',enemyView);row.className='bp-enemy-row';row.style.cssText='border-top:1px solid #393939;padding:6px 0';activityDot(row,m);const a=el('a',String(m.name||m.id),row);a.href='https://www.torn.com/profiles.php?XID='+encodeURIComponent(m.id);a.target=mobile?'_self':'_blank';a.rel='noopener noreferrer';a.style.color='#eee';const st=state(m.status),r=remaining(m.status);const sc=statusIcon(row,m);const n=el('span',' • '+st+(r?' '+clock(r):''),row);n.style.color=sc;if(r){n.dataset.until=m.status.until;n.dataset.prefix=' • '+st;}travelRow(row,m,'enemy');const v=estimate(m),t=threat(m);el('div','Activity: '+(m.last_action?.status||'Unknown')+' | Estimated stats: '+(v?compact(v):'Unknown'),row);el('div',t<0?'UNKNOWN':tiers[t]+' • '+(v/ownStats).toFixed(2)+'× your stats',row).style.color=colors[t]||'#aaa';const kind=targetClass(m);if(kind)el('div',kind.toUpperCase()+' TARGET',row).style.color=kind==='even'?'#82baff':'#83d9a1';button(watched.has(String(m.id))?'Unwatch':'Watch',()=>{const id=String(m.id);if(watched.has(id))watched.delete(id);else watched.add(id);write('targetWatchlist',[...watched]);renderEnemies();},row);if(st==='Okay')attackLink(row,m);}}
function acceptEnemies(arr){observeFlights("enemy",arr,enemies,enemyUpdated);const prev=new Map(enemies.map(m=>[m.id,m]));for(const m of arr){const old=prev.get(m.id);if(!old)continue;const a=state(old.status),b=state(m.status),changes=[];if(a==='Hospital'&&b!=='Hospital')changes.push('left hospital');if(['Traveling','Abroad'].includes(a)&&b==='Okay')changes.push('returned to Torn');if(old.last_action?.status&&old.last_action.status!=='Online'&&m.last_action?.status==='Online')changes.push('came online');if(a==='Jail'&&b!=='Jail')changes.push('left jail');if(a!=='Okay'&&b==='Okay')opportunity(m);if(changes.length&&radarEligible(m)&&!radarEligible(old)){const tier=threat(m);if(tier===3||tier===2){queueAudio(tier===3?'critical':'high');logEvent('Threats',tiers[tier]+' THREAT',String(m.name||m.id)+' — '+changes.join(', ')+' • '+(estimate(m)/ownStats).toFixed(2)+'×');}}if(changes.length&&(!ffKey||threat(m)<0||threat(m)>=threshold))events.unshift(new Date().toLocaleTimeString()+' • '+(m.name||m.id)+' — '+changes.join(', ')+' ['+(tiers[threat(m)]||'UNKNOWN')+']');}events=events.slice(0,100);enemies=arr;enemyUpdated=Date.now();enemyError='';refreshFF();}

selectTab(pages[selected]?selected:'Overview');

function parseBattleStats(d){
 const b=d.battlestats??d.battle_stats??d;
 const values={};for(const n of ['strength','defense','speed','dexterity']){const raw=b[n];const v=Number(typeof raw==='object'&&raw!==null?raw.value??raw.base:raw);if(raw==null||!Number.isFinite(v)||v<0)throw Error('Unexpected battle stats response');values[n]=v;}
 const total=Object.values(values).reduce((a,b)=>a+b,0);if(total<=0)throw Error('Invalid battle stats total');return {...values,total};
}
async function syncOwnStats(k){if(statsBusy||Date.now()-statsAt<60000)return;statsBusy=true;statsAt=Date.now();const gen=statsGeneration;try{const d=await request('user/battlestats',k);if(gen!==statsGeneration||k!==key)return;liveStats=parseBattleStats(d);ownStats=liveStats.total;statsError='';}catch(e){if(gen!==statsGeneration||k!==key)return;statsError=e.message;if(!liveStats)ownStats=manualStats;}finally{statsBusy=false;render();renderEnemies();}}
function renderOwnStats(){const details=el('details','',status);details.open=read('statsExpanded',false);details.ontoggle=()=>write('statsExpanded',details.open);el('summary','YOUR BATTLE STATS • '+(ownStats>0?ownStats.toLocaleString('en-US'):'Unavailable'),details).style.cssText='cursor:pointer;padding:8px 0;font-weight:bold';const g=el('div','',details);g.className='bp-grid';tile(g,'Total',ownStats>0?ownStats.toLocaleString('en-US'):'Unavailable','#ffc66d');if(liveStats){for(const [n,c] of Object.entries({strength:'#ff7373',defense:'#82baff',speed:'#facc15',dexterity:'#83d9a1'}))tile(g,n.toUpperCase(),liveStats[n].toLocaleString('en-US'),c);}const msg=el('p',liveStats?'Automatic sync • '+new Date(statsAt).toLocaleTimeString():statsError?'Automatic sync unavailable • '+(manualStats?'Manual fallback':'No fallback')+' • '+statsError:'Waiting for automatic sync',details);msg.className='bp-caption';}
const remaining=s=>Math.max(0,Number(s?.until||0)-Math.floor(Date.now()/1000));
const clock=n=>[Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(x=>String(x).padStart(2,'0')).join(':');
const state=s=>String(s?.state||'Unknown');
function quickLink(parent,label,path){const a=el('a',label,parent);a.href='https://www.torn.com/'+path;a.style.cssText='display:block;background:#382027;color:#fff;border:1px solid #98505a;border-radius:6px;padding:10px;text-align:center;margin:6px 0;font-weight:bold';return a;}
function renderBudget(){const a=Number(amount.value),q=Number(quantity.value);const total=a*q*chosen.size;budgetResult.textContent=amount.value!==''&&quantity.value!==''&&Number.isSafeInteger(a)&&a>=0&&Number.isSafeInteger(q)&&q>=1&&Number.isSafeInteger(total)?chosen.size+' selected • Reward subtotal: $'+total.toLocaleString('en-US')+' (fees excluded)':'Enter valid whole-number amounts.';}
function renderDefense(){
 defenseRows.replaceChildren();const fresh=updated&&Date.now()-updated<=90000&&!error;
 const allies=members.filter(m=>String(m.id)!==String(me?.id)&&/^\d+$/.test(String(m.id)));
 for(const id of chosen)if(!allies.some(m=>String(m.id)===id))chosen.delete(id);
 renderBudget();el('p','Select consenting allies only. Priority is based on status, not a prediction of attacks. Open profile and place bounty manually.',defenseRows).className='bp-caption';
 if(!fresh){el('p','Faction data unavailable or stale.',defenseRows);return;}
 const priority=m=>state(m.status)==='Okay'?0:state(m.status)==='Hospital'&&remaining(m.status)>0&&remaining(m.status)<=300?1:2;
 const g=el('div','',defenseRows);g.className='bp-grid';tile(g,'Available allies',allies.filter(m=>priority(m)===0).length,'#ff7373');tile(g,'Hospital release ≤5m',allies.filter(m=>priority(m)===1).length,'#ffc66d');
 const mode=defenseFilter.value;let shown=0;
 for(const m of [...allies].sort((a,b)=>priority(a)-priority(b)||remaining(a.status)-remaining(b.status))){const st=state(m.status),p=priority(m),id=String(m.id);if(!String(m.name||id).toLowerCase().includes(defenseSearch.value.toLowerCase()))continue;if(mode==='Priority only'&&p===2||mode==='Available'&&st!=='Okay'||mode==='Hospital'&&st!=='Hospital'||mode==='Release ≤5m'&&p!==1)continue;shown++;
 const row=el('div','',defenseRows);row.style.cssText='border-top:1px solid #39343b;padding:8px 0';const label=el('label','',row);const cb=el('input','',label);cb.type='checkbox';cb.checked=chosen.has(id);cb.onchange=()=>{if(cb.checked)chosen.add(id);else chosen.delete(id);renderBudget();};el('span',' '+String(m.name||id),label);
 const t=el('div',p===0?'AVAILABLE — review protection':p===1?'RELEASE APPROACHING':st,row);t.style.color=p===0?'#ff7373':p===1?'#ffc66d':'#aaa';if(st==='Hospital'&&remaining(m.status)){const timer=el('div',clock(remaining(m.status)),row);timer.dataset.until=m.status.until;timer.dataset.prefix='Hospital release:';}
 const a=el('a','Open profile / bounty',row);a.href='https://www.torn.com/profiles.php?XID='+encodeURIComponent(id);a.target=mobile?'_self':'_blank';a.rel='noopener noreferrer';a.style.color='#82baff';
 }if(!shown)el('p','No matching allies.',defenseRows);
}
function renderProtection(){
 protection.replaceChildren();el('h3','EMERGENCY PROTECTION',protection);
 const fresh=updated&&Date.now()-updated<=90000&&!error;
 const enemyFresh=enemyUpdated&&Date.now()-enemyUpdated<=90000&&!enemyError;
 const g=el('div','',protection);g.className='bp-grid';
 tile(g,'Your status',fresh?state(me?.status):'Unknown',fresh&&state(me?.status)==='Okay'?'#ff7373':'#aaa');
 if(fresh&&state(me?.status)==='Hospital'&&remaining(me.status)){const t=tile(g,'Hospital release',clock(remaining(me.status)),'#ffc66d');t.dataset.until=me.status.until;}
 if(panic)el('p','PANIC MODE — priority view only. No automatic game actions.',protection).style.color='#ff7373';
 quickLink(protection,'IPECAC SYRUP — OPEN ITEMS','item.php?bp-medical=1');
 quickLink(protection,'QUICK TRAVEL — OPEN TRAVEL AGENCY','travelagency.php');
 el('p','Use the highlighted Quick Items tile or Medical inventory manually. Travel must also be selected and confirmed manually.',protection).className='bp-caption';
 el('h4','THREAT RADAR',protection);
 if(!enemyFresh){el('p','Enemy status unavailable or stale.',protection);return;}
 const available=enemies.filter(m=>state(m.status)==='Okay');
 const threats=available.filter(m=>threat(m)>=threshold&&threat(m)>=0).sort((a,b)=>estimate(b)-estimate(a));
 tile(protection,'Available enemies above threshold',threats.length,'#ff7373');
 el('p','Unknown estimates: '+available.filter(m=>threat(m)<0).length+' • Status and stats are estimates, not attack predictions.',protection).className='bp-caption';
 for(const m of threats){const row=el('div','',protection);row.style.cssText='border-top:1px solid #39343b;padding:7px 0';activityDot(row,m);const a=el('a',String(m.name||m.id),row);a.href='https://www.torn.com/profiles.php?XID='+encodeURIComponent(m.id);a.target=mobile?'_self':'_blank';a.rel='noopener noreferrer';a.style.color='#eee';el('div',tiers[threat(m)]+' • '+compact(estimate(m))+' • '+(estimate(m)/ownStats).toFixed(2)+'× • '+(m.last_action?.status||'Unknown'),row).style.color=colors[threat(m)];}
}
const radarSince=new Map();let radarTarget='',radarMin=String(read('radarMin','2'));
const radarSelect=el('select','',pages.Settings);el('h4','LIVE THREAT RADAR',pages.Settings).before(radarSelect);for(const [v,label] of [['-1','ALL'],['1','MEDIUM+'],['2','HIGH+'],['3','CRITICAL']]){const o=el('option',label,radarSelect);o.value=v;}radarSelect.value=radarMin;radarSelect.onchange=()=>{radarMin=radarSelect.value;write('radarMin',radarMin);renderSnapshot();};
function radarEligible(m){return state(m.status)==='Okay'&&['Online','Idle'].includes(m.last_action?.status);}
function renderLiveRadar(){
 if(radarTarget!==enemyId){radarSince.clear();radarTarget=enemyId;}
 const box=el('div','',snapshot);box.style.cssText='border:1px solid #78313c;border-radius:8px;padding:8px;margin:8px 0';
 el('h4','ACTIVE ENEMY THREATS',box).style.color='#ff7373';
 if(!enemyId||!enemyUpdated||enemyError||Date.now()<retryAfter||Date.now()-enemyUpdated>20000){el('p','Enemy data unavailable or stale — radar cannot confirm threats.',box);return;}
 const current=enemies.filter(radarEligible);const ids=new Set(current.map(m=>String(m.id)));for(const id of radarSince.keys())if(!ids.has(id))radarSince.delete(id);for(const id of ids)if(!radarSince.has(id))radarSince.set(id,Math.floor(Date.now()/1000));
 const rows=current.filter(m=>threat(m)>=Number(radarMin)).sort((a,b)=>threat(b)-threat(a)||(estimate(b)||0)-(estimate(a)||0));
 el('div',rows.length+' active • '+current.length+' online / idle • '+new Date(enemyUpdated).toLocaleTimeString(),box).className='bp-caption';
 if(!rows.length)el('p',current.some(m=>threat(m)<0)&&Number(radarMin)>=0?'No confirmed threats at selected tier; some estimates unknown.':'NO ACTIVE THREATS AT SELECTED TIER',box);
 for(const m of rows){const row=el('div','',box);row.style.cssText='border-top:1px solid #59303a;padding:7px 0;overflow-wrap:anywhere';activityDot(row,m);el('strong',String(m.name||m.id),row);const t=threat(m),v=estimate(m);el('div',(m.last_action?.status||'Unknown')+' • '+(tiers[t]||'UNKNOWN')+' • '+(v?compact(v):'Unknown')+(v&&ownStats>0?' • '+(v/ownStats).toFixed(2)+'×':''),row).style.color=colors[t]||'#aaa';const timer=el('div','',row);timer.className='bp-caption';timer.dataset.since=radarSince.get(String(m.id));timer.dataset.prefix='Active for';const actions=el('div','',row);actions.style.cssText='display:flex;gap:4px;flex-wrap:wrap;align-items:center';const profile=el('a','PROFILE',actions);profile.href='https://www.torn.com/profiles.php?XID='+encodeURIComponent(m.id);profile.target=mobile?'_self':'_blank';profile.rel='noopener noreferrer';profile.style.cssText='color:#eee;padding:8px';button(watched.has(String(m.id))?'UNWATCH':'WATCH',()=>{const id=String(m.id);if(watched.has(id))watched.delete(id);else watched.add(id);write('targetWatchlist',[...watched]);renderSnapshot();renderEnemies();},actions);attackLink(actions,m);const attack=actions.lastElementChild;if(attack?.tagName==='A')attack.style.cssText='color:#ffb5bb;background:#751d2a;border:1px solid #e04a59;border-radius:5px;padding:8px;font-weight:bold';}
}
function renderSnapshot(){
 snapshot.hidden=!active;if(!active)return;snapshot.replaceChildren();
 const fresh=updated&&Date.now()-updated<=90000&&!error;
 const ef=enemyUpdated&&Date.now()-enemyUpdated<=90000&&!enemyError;
 const allies=members.filter(m=>String(m.id)!==String(me?.id)&&/^\d+$/.test(String(m.id)));
 const available=enemies.filter(m=>state(m.status)==='Okay');
 const known=available.filter(m=>threat(m)>=0);
 const tc=ef&&ownStats>0&&ffKey&&!ffError?known.filter(m=>threat(m)>=threshold).length:null;
 const targets=ef&&ownStats>0&&ffKey&&!ffError&&ffCache.size?available.filter(eligible).length:null;
 const bc=fresh?allies.filter(m=>state(m.status)==='Okay').length:null;
 const hc=fresh?allies.filter(m=>state(m.status)==='Hospital'&&remaining(m.status)>0&&remaining(m.status)<=300).length:null;
 el('h4','TACTICAL SNAPSHOT',snapshot);const g=el('div','',snapshot);g.style.cssText='display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin-bottom:8px';
 for(const [label,value,desc,color,tab,f] of [['TARGETS',targets,'Available','#83d9a1','Enemies','All targets'],['THREATS',tc,'Above threshold','#ff7373','Protection',''],['BOUNTY',bc,'Exposed allies','#fb923c','Bounty','Available'],['HOSPITAL',hc,'Release ≤5m','#ffc66d','Bounty','Release ≤5m']]){
 const btn=button('',()=>{if(tab==='Enemies'){targetFilter.value=f;enemySearch.value='';renderEnemies();}else if(f){defenseSearch.value='';defenseFilter.value=f;renderDefense();}selectTab(tab);},g);btn.style.cssText='min-width:0;margin:0;padding:7px 3px;border:1px solid #78313c;border-radius:8px;background:#1c1b20;color:#eee;overflow-wrap:anywhere';el('div',label,btn).style.fontSize='10px';el('div',value===null?'—':String(value),btn).style.cssText='font-size:24px;font-weight:bold;color:'+(value===null?'#aaa':value===0?'#83d9a1':color);el('div',desc,btn).style.cssText='font-size:10px;color:#aaa';}
 if(ef&&available.length>known.length)el('div','Available enemies with unknown estimates: '+(available.length-known.length),snapshot).className='bp-caption';
 if(latestOpportunity&&ef){const m=available.find(x=>String(x.id)===latestOpportunity.id);if(m){const b=el('div','',snapshot);b.style.cssText='border:1px solid #37684a;background:#19291f;padding:8px;border-radius:8px;margin-bottom:8px;color:#eee';el('div','LATEST OPPORTUNITY',b).style.color='#83d9a1';el('div',latestOpportunity.name+' • '+latestOpportunity.kind.toUpperCase()+' • '+(estimate(m)?compact(estimate(m)):'Unknown'),b);attackLink(b,m);}}
 renderLiveRadar();

}
function render(){quickActions.hidden=!active;renderSnapshot();renderWar();status.replaceChildren();factionStatus.replaceChildren();list.replaceChildren();renderProtection();renderDefense();if(panic){el('p','PANIC MODE ACTIVE — see Protection for priority threats.',status).style.color='#ff7373';}el('div','Auto refresh: '+(active?'Enemies 5s / Allies 15s / Score 15s / Chain 10s':'60s'),status);if(error)el('p',error,status);if(!updated){el('p','No data yet. Configure API key and refresh.',status);return;}const stale=Date.now()-updated>90000;el('p',(stale?'STALE — ':'')+'Last refresh: '+new Date(updated).toLocaleTimeString(),status);if(me){if(active&&!stale&&!error&&state(me.status)==='Hospital'&&remaining(me.status)>0){const t=tile(status,'PERSONAL HOSPITAL RELEASE',clock(remaining(me.status)),'#ffc66d');t.dataset.until=me.status.until;}if(state(me.status)==='Hospital'&&remaining(me.status)>0&&remaining(me.status)<=300&&!stale)el('strong','YOUR HOSPITAL RELEASE IS NEAR',status);const n=el('p','You: '+state(me.status)+(remaining(me.status)?' • '+clock(remaining(me.status)):''),status);if(remaining(me.status)){n.dataset.until=me.status.until;n.dataset.prefix='You: '+state(me.status)+' •';}}
const sorted=[...members].sort((a,b)=>(state(a.status)==='Okay'?0:1)-(state(b.status)==='Okay'?0:1)||remaining(a.status)-remaining(b.status));
const counts={Hospital:0,Traveling:0,Abroad:0,Okay:0};for(const m of members){const s=state(m.status);if(s in counts)counts[s]++;}el('h4','FACTION STATUS',factionStatus);const g=el('div','',factionStatus);g.className='bp-grid';for(const [n,c] of Object.entries(counts)){const v=tile(g,n,c,({Hospital:'#83d9a1',Traveling:'#82baff',Abroad:'#c4a4ff',Okay:'#ff7373'})[n]);const t=v.parentElement;t.style.cursor='pointer';t.tabIndex=0;t.setAttribute('role','button');t.onclick=()=>{filter.value='';stateFilter.value=n;render();selectTab('Faction');};t.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();t.click();}};}
renderOwnStats();for(const m of sorted){const s=state(m.status),r=remaining(m.status);if(!String(m.name||m.id).toLowerCase().includes(filter.value.toLowerCase()) || (stateFilter.value!=='All' && (stateFilter.value==='Other'?s in counts:s!==stateFilter.value)))continue;const row=el('div','',list);row.style.cssText='border-top:1px solid #393939;padding:6px 0';activityDot(row,m);const a=el('a',String(m.name||m.id),row);a.href='https://www.torn.com/profiles.php?XID='+encodeURIComponent(m.id);a.target=mobile?'_self':'_blank';a.rel='noopener noreferrer';a.style.color='#eee';const sc=statusIcon(row,m);const t=el('span',' • '+s+(r?' '+clock(r):''),row);if(r){t.dataset.until=m.status.until;t.dataset.prefix=' • '+s;}t.style.color=sc;travelRow(row,m,'ally');if(s==='Okay'&&!stale)el('div','Potential exposure — review profile manually.',row);if(s==='Hospital'&&r>0&&r<=300&&!stale){el('div','Hospital release approaching',row).style.color='#ffc66d';const token=m.id+':'+m.status.until;if(!alerted.has(token)){alerted.add(token);}}}}
function tile(parent,label,value,color){const t=el('div','',parent);t.className='bp-tile';el('div',label,t).className='bp-label';const v=el('div',String(value),t);v.className='bp-value';if(color)v.style.color=color;return v;}
function renderWar(){
 warView.replaceChildren();const now=Math.floor(Date.now()/1000);const fmt=v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))?Number(v).toLocaleString('en-US'):'Unavailable';
 if(!auto)el('div','MANUAL ENEMY OVERRIDE',warView).className='bp-caption';
 if(warError){el('p',warError,warView).style.color='#ff7373';return;}
 if(!warChecked){el('p',key?'Checking ranked war...':'Set API key to detect wars.',warView);return;}
 if(!war){const h=el('div','FACTION WAR STATUS',warView);h.className='bp-heading';h.style.color='#83d9a1';el('div','Waiting for ranked war',warView).className='bp-meta';return;}
 const scheduled=war.start>now;const h=el('div',scheduled?'UPCOMING FACTION WAR':'FACTION WAR',warView);h.className='bp-heading';h.style.color=scheduled?'#ffc66d':'#ff7373';
 const match=el('div','',warView);match.className='bp-match';el('div',ownName||'Your faction',match);el('span','VS',match).style.color='#aaa';el('div',war.name,match);
 const date=el('div',new Date(war.start*1000).toLocaleString(),warView);date.className='bp-meta';date.style.textAlign='center';
 const label=el('div',scheduled?'WAR STARTS IN':'WAR DURATION',warView);label.className='bp-label';label.style.textAlign='center';
 const timer=el('div','',warView);timer.className='bp-timer';timer.dataset[scheduled?'until':'since']=war.start;timer.dataset.prefix='';timer.dataset.days='1';
 if(!scheduled){const g=el('div','',warView);g.className='bp-grid';tile(g,ownName||'Your faction',fmt(war.ownScore),'#83d9a1');tile(g,war.name,fmt(war.enemyScore),'#ff7373');if(war.ownScore!=null&&war.enemyScore!=null){const x=Number(war.ownScore),y=Number(war.enemyScore),lead=x-y;if(x>=0&&y>=0&&x+y>0){const bar=el('div','',warView);bar.className='bp-scorebar';el('div','',bar).style.cssText='background:#49ba79;width:'+100*x/(x+y)+'%';el('div','',bar).style.cssText='background:#d64b5d;flex:1';}el('div',lead>=0?'Leading by '+fmt(lead):'Behind by '+fmt(-lead),warView).style.color=lead>=0?'#83d9a1':'#ff7373';}const m=el('div','',warView);m.className='bp-grid';tile(m,'Faction respect',fmt(factionRespect));tile(m,'Current chain',fmt(chain?.current));tile(m,'Target lead',fmt(war.target));if(war.target!=null&&war.ownScore!=null&&war.enemyScore!=null)tile(m,'Lead required',fmt(Math.max(0,Number(war.target)-Number(war.ownScore)+Number(war.enemyScore))));if(chain?.timeout!=null&&Number(chain.timeout)>0){const t=tile(m,'Chain timeout','');t.dataset.until=Math.floor(chainAt/1000)+Number(chain.timeout);t.dataset.prefix='';}if(metricsError)el('div',metricsError,warView).style.color='#ffc66d';}
 el('div','War data: '+new Date(warChecked).toLocaleTimeString(),warView).className='bp-caption';updateTimers();
}
function setTarget(id){if(enemyId===id)return;if(String(read('bpFlightEnemy',''))!==String(id)){flights.enemy.clear();write('bpFlightEnemy',String(id));saveFlights();}latestOpportunity=null;targetLast.clear();clearFF();enemyId=id;enemies=[];events=[];enemyUpdated=0;enemyError='';}
function parseWar(d,own){
 const root=d.wars??d; const raw=root.ranked??root.ranked_war??root.rankedwar;
 if(raw===null || (Array.isArray(raw)&&!raw.length))return null;
 if(raw===undefined)throw Error('Unrecognized wars response');
 const rows=Array.isArray(raw)?raw:raw.factions||raw.war||raw.start?[raw]:Object.values(raw);
 for(const row of rows){const w=row.war??row;const start=Number(w.start??w.start_timestamp);const end=Number(w.end??w.end_timestamp??0);if(!start||!Number.isFinite(end))throw Error('Unrecognized ranked war dates');if(w.winner|| (end>0&&end<=Date.now()/1000))continue;
 const fs=row.factions??w.factions;if(!fs||typeof fs!=='object')throw Error('Missing ranked war factions');
 const sides=Object.entries(fs).map(([id,f])=>({id:String(f.id??f.faction_id??(Array.isArray(fs)?'':id)),name:f.name??f.faction_name,score:f.score??null}));
 if(sides.length!==2||!sides.some(f=>f.id===own))throw Error('Cannot identify own faction in ranked war');const other=sides.find(f=>f.id!==own);if(!/^[1-9]\d*$/.test(other.id))throw Error('Invalid enemy faction ID');return {id:other.id,name:other.name||'Faction '+other.id,start,ownScore:sides.find(f=>f.id===own).score,enemyScore:other.score,target:w.target??null};}
 return null;
}
let ownId=betaMembership.id, ownName=betaMembership.name, factionRespect=betaMembership.respect, chain=null, chainAt=0, metricsError='';
async function detectWar(k){try{if(!ownId){const b=await request('faction/basic',k);const basic=b.basic??b.faction??b;ownId=String(basic.id??'');ownName=basic.name??'';factionRespect=basic.respect??null;if(!/^[1-9]\d*$/.test(ownId))throw Error('Cannot identify own faction');}const d=await request('faction/wars',k);if(k!==key)return;war=parseWar(d,ownId);warError='';}catch(e){if(k!==key)return;warError='War detection: '+e.message;}finally{if(k===key)warChecked=Date.now();}}
let lastAttempt=0;const jobAt={},running=new Set();
function job(name,interval,fn,force=false){const now=Date.now();pruneBudget();if(running.has(name)||now<retryAfter||requestTimes.length>=API_LIMIT||now-(jobAt[name]||0)<(force?Math.min(interval,5000):interval))return;running.add(name);jobAt[name]=now;Promise.resolve().then(fn).catch(e=>{if(name==='enemy')enemyError=e.message;else error=e.message;slowUntil=Math.max(slowUntil,Date.now()+300000);}).finally(()=>{running.delete(name);checkWarAudio();checkPersonalHospital();flushAudio();render();renderEnemies();});}
async function refresh(force=true){if(!key||!visible()||Date.now()<retryAfter)return;lastAttempt=Date.now();const k=key,normal=60000, factor=Date.now()<slowUntil?2:1;pruneBudget();if(requestTimes.length>=API_LIMIT)return;
 if(Date.now()-betaVerifiedAt>=60000){job('membership',60000,async()=>{const check=await verifyMembership(k);if(!check.allowed||check.id!==betaMembership.id){location.reload();return;}betaVerifiedAt=Date.now();factionRespect=check.respect;},false);return;}
 syncOwnStats(k);
 job('war',active&&war&&war.start<=Date.now()/1000?15000*factor:normal,async()=>{await detectWar(k);if(k!==key)return;if(auto&&!warError)setTarget(war?war.id:'');},force);
 job('metrics',active?10000*factor:normal,async()=>{if(!war||warError||war.start>Date.now()/1000){chain=null;metricsError='';return;}try{const d=await request('faction/chain',k);if(k!==key)return;chain=d.chain??null;chainAt=Date.now();metricsError='';}catch(e){metricsError='Chain data stale: '+e.message;}},force);
 job('own',active?15000*factor:normal,async()=>{const u=await request('user/basic',k);if(k!==key)return;me=u.profile||u.basic||u;},force);
 job('allies',active?15000*factor:normal,async()=>{const f=await request('faction/members',k);if(k!==key)return;const arr=f.members;if(!Array.isArray(arr))throw Error('Unexpected faction response');if(updated){const previous=new Map(members.map(m=>[String(m.id),m]));for(const m of arr){if(String(m.id)===String(me?.id))continue;const old=previous.get(String(m.id));if(old&&state(old.status)!==state(m.status)){if(state(m.status)==='Hospital')logEvent('Faction','ALLY HOSPITALIZED',m.name||m.id);if(state(old.status)==='Hospital'&&state(m.status)==='Okay'){queueAudio('ally');logEvent('Faction','ALLY LEFT HOSPITAL',m.name||m.id);}}}}observeFlights('ally',arr,members,updated);members=arr;updated=Date.now();error='';},force);
 const target=enemyId;if(target)job('enemy',active?5000*factor:normal,async()=>{const d=await request('faction/'+target+'/members',k);if(k!==key||target!==enemyId)return;if(!Array.isArray(d.members))throw Error('Unexpected enemy faction response');acceptEnemies(d.members);},force);
}
setInterval(()=>{if(visible()&&key)refresh(false);},500);

// Local observation only: no inferred departure for a flight already in progress.
const flightTimes={'mexico':26,'cayman islands':35,'canada':41,'hawaii':134,'united kingdom':159,'argentina':167,'switzerland':175,'japan':225,'china':242,'uae':271,'south africa':297};
const flights={ally:new Map(),enemy:new Map()};const savedFlights=read('bpFlights',{});for(const side of ['ally','enemy'])for(const [id,r] of Object.entries(savedFlights[side]||{}))if(r&&r.late>Date.now()/1000&&r.member)flights[side].set(id,r);function saveFlights(){write('bpFlights',Object.fromEntries(Object.entries(flights).map(([side,map])=>[side,Object.fromEntries(map)])));}
function flightRoute(m,old){const d=String(m.status?.description||'').toLowerCase();const country=Object.keys(flightTimes).find(c=>d.includes(c))|| (d.includes('united arab emirates')?'uae':null);const returning=/return|back to torn|travel(?:ing|ling) to torn/.test(d);const prior=String(old?.status?.description||'').toLowerCase();const place=country||(returning?Object.keys(flightTimes).find(c=>prior.includes(c)):null);return {place,returning,description:d};}
function observeFlights(side,arr,previous,at){const map=flights[side],now=Date.now()/1000,oldMap=new Map(previous.map(m=>[String(m.id),m]));const seen=new Set();for(const m of arr){const id=String(m.id),old=oldMap.get(id),st=state(m.status);seen.add(id);if(st!=='Traveling'){if(map.has(id)&&st==='Okay')logEvent('Travel','ARRIVED IN TORN',m.name||id);map.delete(id);continue;}const existing=map.get(id),route=flightRoute(m,old);if(existing&&existing.description===route.description){existing.member=m;continue;}const observed=old&&state(old.status)!=='Traveling'&&at&&now-at/1000<=90;const duration=flightTimes[route.place];const record={...route,member:m,early:observed&&duration?at/1000+duration*60*.15:null,late:observed&&duration?now+duration*60:null,fired:false};map.set(id,record);if(observed)logEvent('Travel','FLIGHT DETECTED',(m.name||id)+' • '+route.description); }for(const id of map.keys())if(!seen.has(id))map.delete(id);saveFlights();}
function travelText(record){if(!record?.early)return record?.source==='unavailable'?'ETA unknown — Premium data unavailable':'ETA unknown — departure or route not observed';const now=Date.now()/1000;if(now>record.late)return 'ETA window elapsed — awaiting API confirmation';const t=v=>new Date(v*1000).toISOString().slice(11,16);return 'Estimated landing: '+clock(Math.max(0,Math.ceil(record.early-now)))+' – '+clock(Math.max(0,Math.ceil(record.late-now)))+' ('+t(record.early)+'–'+t(record.late)+' TCT)';}
function statusIcon(row,m){const st=state(m.status), returning=/return|back to torn|travel(?:ing|ling) to torn/i.test(m.status?.description||'');const defs={Hospital:['M12 4v16M4 12h16','#f87171'],Okay:['M5 12l4 4 10-10','#83d9a1'],Traveling:[returning?'M3 5l18 11-2 2L3 13z M3 21h18':'M3 15l16-10 2 2L8 19z M3 21h18','#82baff'],Abroad:['M12 21s-7-8-7-12a7 7 0 1 1 14 0c0 4-7 12-7 12z M12 9h.01','#c084fc'],Jail:['M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3','#ffc66d']};const [d,c]=defs[st]||['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 8v5 M12 16h.01','#aaa'];const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','16');svg.setAttribute('height','16');svg.setAttribute('aria-hidden','true');svg.style.cssText='vertical-align:middle;margin-left:6px;color:'+c;path.setAttribute('d',d);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2.5');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);row.append(svg);return c;}
function activityDot(row,m){const a=m.last_action?.status||'Unknown';const dot=el('span','',row);dot.title=a;dot.setAttribute('aria-label',a);dot.style.cssText='display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px;background:'+({Online:'#4ade80',Idle:'#fbbf24',Offline:'#6b7280'}[a]||'#aaa');}
// Premium flight estimates are separate from persisted local observations.
let travelMode=read('bpTravelMode','auto');if(!['local','premium','auto'].includes(travelMode))travelMode='auto';
let premiumKey='',premiumState=null,premiumChecked=0,premiumPause=0,premiumBusy=false,premiumGeneration=0;const premiumFlights=new Map();
diagnosticStage='travel settings';
const travelSettings=el('div','',pages.Settings);el('h3','Travel Intelligence',travelSettings);const modeSelect=el('select','',travelSettings);for(const [v,t] of [['auto','Automatic / Hybrid (Recommended)'],['local','Local Estimation (Free)'],['premium','FFScouter Premium only']]){const o=el('option',t,modeSelect);o.value=v;}modeSelect.value=travelMode;const premiumLabel=el('p','',travelSettings);el('p','Premium mode sends traveling ally and enemy IDs to FFScouter using your saved FFScouter key. No additional flight requests in Local mode.',travelSettings);
function premiumStatus(){premiumLabel.textContent=travelMode==='local'?'Local estimation only':!ffKey?'Configure FFScouter key':premiumState===true?'FFScouter Premium active':premiumState===false?'Premium unavailable': 'Premium status not verified';if(Date.now()<premiumPause)premiumLabel.textContent+=' • API cooldown';}
function resetPremium(){premiumGeneration++;premiumFlights.clear();premiumState=null;premiumChecked=0;premiumPause=0;premiumKey=ffKey;premiumStatus();}
modeSelect.addEventListener('change',()=>{travelMode=modeSelect.value;write('bpTravelMode',travelMode);resetPremium();render();renderEnemies();pollPremium();});
function premiumRequest(path,params,k){return new Promise((resolve,reject)=>http({method:'GET',url:'https://ffscouter.com/api/v1/'+path+'?'+new URLSearchParams({key:k,...params}),timeout:15000,onload:r=>{try{const d=JSON.parse(r.responseText);const headers=String(r.responseHeaders||'');const remaining=headers.match(/^x-ratelimit-remaining:\s*(\d+)/im);const reset=headers.match(/^x-ratelimit-reset-timestamp:\s*(\d+)/im);if(remaining&&Number(remaining[1])<=5)premiumPause=Math.max(Date.now()+60000,reset?Number(reset[1])*1000:0);if(r.status!==200||d.code!==undefined){const e=Error('FFScouter request rejected');e.code=Number(d.code);e.http=r.status;throw e;}resolve(d);}catch(e){reject(e);}},onerror:()=>reject(Error('Network error')),ontimeout:()=>reject(Error('Timeout'))}));}
function effectiveFlight(side,id){const local=flights[side].get(String(id));if(!local)return null;const p=premiumFlights.get(side+':'+id);if(travelMode!=='local'&&premiumState===true&&p?.record===local&&p.early&&p.late>=Date.now()/1000&&Date.now()-p.at<300000)return {...local,early:p.early,late:p.late,source:'premium'};return travelMode==='premium'?{...local,early:null,late:null,source:'unavailable'}:{...local,source:'local'};}
async function pollPremium(){if(!visible())return;if(premiumKey!==ffKey)resetPremium();if(premiumBusy||travelMode==='local'||!ffKey||!active||Date.now()<premiumPause)return;premiumBusy=true;const k=ffKey,g=premiumGeneration;const valid=()=>g===premiumGeneration&&k===ffKey&&travelMode!=='local'&&active;try{if(Date.now()-premiumChecked>=300000){const d=await premiumRequest('check-key',{},k);if(!valid())return;premiumState=d.is_premium===true;premiumChecked=Date.now();}if(!premiumState||Date.now()<premiumPause)return;const now=Date.now();const candidates=[];for(const [side,map] of Object.entries(flights)){if(side==='enemy'?(enemyError||now-enemyUpdated>90000):(error||now-updated>90000))continue;for(const [id,r] of map){const cache=premiumFlights.get(side+':'+id);if(!cache||cache.record!==r||now-cache.at>=120000)candidates.push({side,id,r,at:cache?.at||0});}}candidates.sort((a,b)=>a.at-b.at);const c=candidates[0];if(!c)return;const d=await premiumRequest('player-flights',{target:c.id},k);if(!valid()||flights[c.side].get(c.id)!==c.r)return;const a=Number(d.current?.earliest_arrival_time),b=Number(d.current?.latest_arrival_time);const ok=Number.isFinite(a)&&Number.isFinite(b)&&a>0&&a<=b&&b>=Date.now()/1000&&b<Date.now()/1000+86400;premiumFlights.set(c.side+':'+c.id,{record:c.r,at:Date.now(),early:ok?a:null,late:ok?b:null});}catch(e){if(valid()){if(e.code===19){premiumState=false;premiumChecked=Date.now();}else{premiumPause=Date.now()+(e.code===20||e.http===429?300000:60000);premiumState=null;premiumChecked=0;}premiumFlights.clear();}}finally{premiumBusy=false;premiumStatus();}}
button('Check Premium status',async()=>{if(premiumBusy||travelMode==='local'||!ffKey||Date.now()<premiumPause)return;if(premiumKey!==ffKey)resetPremium();premiumBusy=true;const k=ffKey,g=premiumGeneration;try{const d=await premiumRequest('check-key',{},k);if(g===premiumGeneration&&k===ffKey){premiumState=d.is_premium===true;premiumChecked=Date.now();}}catch(e){if(g===premiumGeneration){premiumState=null;premiumPause=Date.now()+60000;}}finally{premiumBusy=false;premiumStatus();}},travelSettings);premiumStatus();setInterval(pollPremium,6000);
function travelRow(row,m,side){const st=state(m.status);if(!['Traveling','Abroad'].includes(st))return;el('div',String(m.status?.description||st),row).style.color='#82baff';if(st==='Abroad'){el('div','Return not started / ETA unknown',row).className='bp-caption';return;}const n=el('div',travelText(effectiveFlight(side,m.id)),row);n.style.color='#ffc66d';const source=el('div','',row);source.className='bp-caption';source.dataset.flightSource=side;source.dataset.flightId=String(m.id);n.dataset.flightSide=side;n.dataset.flightId=String(m.id);}
function checkTravel(){for(const n of panel.querySelectorAll('[data-flight-side]'))n.textContent=travelText(effectiveFlight(n.dataset.flightSide,n.dataset.flightId));for(const n of panel.querySelectorAll('[data-flight-source]')){const r=effectiveFlight(n.dataset.flightSource,n.dataset.flightId);n.textContent=r?.source==='premium'?'SOURCE: FFSCOUTER PREMIUM':r?.source==='unavailable'?'PREMIUM ETA UNAVAILABLE':'SOURCE: BP-TWA LOCAL ESTIMATE';n.style.color=r?.source==='premium'?'#fcd34d':'#82baff';}if(!active)return;const now=Date.now()/1000;for(const [side,map] of Object.entries(flights)){if(side==='enemy'?(enemyError||now-enemyUpdated/1000>90):(error||now-updated/1000>90))continue;for(const [id,local] of map){const r=effectiveFlight(side,id);if(!r||!r.returning||!r.early||r.fired||now<r.early-60||now>r.late)continue;local.fired=true;saveFlights();const m=r.member;const kind=side==='ally'?'travelAlly':threat(m)>=2?'travelThreat':eligible(m)?'travelTarget':null;logEvent('Travel','POSSIBLE RETURN WINDOW',(m.name||m.id)+' • '+travelText(r));if(kind)queueAudio(kind);}}}

function updateTimers(){if(!visible())return;renderAPIStatus();checkTravel();if(mobile&&collapsed)return;const now=Math.floor(Date.now()/1000);for(const n of panel.querySelectorAll('[data-until],[data-since]')){const seconds=Math.max(0,n.dataset.since?now-Number(n.dataset.since):Number(n.dataset.until)-now);n.textContent=(n.dataset.prefix?n.dataset.prefix+' ':'')+(n.dataset.days&&seconds>=86400?Math.floor(seconds/86400)+'d '+clock(seconds%86400):clock(seconds));}}setInterval(updateTimers,1000);setInterval(()=>{if(!visible())return;checkWarAudio();checkPersonalHospital();flushAudio();},1000);setInterval(()=>{if(visible()&&(!mobile||!collapsed))renderSnapshot();},5000);render();renderEnemies();if(key&&visible())refresh();if(mobile)document.addEventListener('visibilitychange',()=>{if(visible()){audioPending=null;updateTimers();if(Date.now()-lastAttempt>=(active?10000:60000))refresh();}});
} catch(e) {
  const line=String(e?.stack||'').match(/:(\d+):(\d+)\)?(?:\n|$)/);
  console.error('BP-TWA STARTUP ERROR\nStage: '+diagnosticStage+'\nType: '+(e?.name||'Error')+'\nLocation: '+(line?line[1]+':'+line[2]:'unknown'));
}
})();

// BP-TWA END OF FILE 0.10.10
