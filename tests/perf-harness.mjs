// Perf operation-counter harness: measures DOM-operation counts (not wall time)
// of the real userscript on a busy simulated feed. Run: node tests/perf-harness.mjs
// These counts are a proxy gate for before/after comparison, not a browser profile.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../rednote-keyboard.user.js', import.meta.url), 'utf8');
function fixture() {
  const timers = new Map(), intervals = [], observers = [], events = {}, opened = [];
  let next = 1, cards = [];
  const C = { qsaFeed:0, rect:0, computed:0, efp:0, create:0, roObserve:0, roUnobserve:0 };
  class Element {
    constructor(tag='div'){ this.tagName=tag.toUpperCase(); this.nodeType=1; this.style={}; this.children=[]; this.isConnected=true; this.attrs={}; this.classList={contains:(c)=>c==='note-item'&&this.tagName==='SECTION'}; }
    appendChild(el){ el.parentElement=this; this.children.push(el); return el; }
    replaceChildren(){ this.children=[]; }
    setAttribute(k,v){ this.attrs[k]=v; }
    getAttribute(k){ return this.attrs[k] ?? null; }
    contains(el){ return el===this || this.children.some(c=>c.contains(el)); }
    querySelector(){ return this.anchor||null; }
    getBoundingClientRect(){ C.rect++; return this.rect; }
    getClientRects(){ return [this.rect]; }
    addEventListener(){}
    remove(){}
  }
  const body = new Element('body');
  const location = { pathname:'/', origin:'https://www.rednote.com', href:'https://www.rednote.com/' };
  const document = {
    body, scrollingElement:{scrollBy(){}}, activeElement:body, hidden:false,
    createElement:(t)=>{ C.create++; return new Element(t); },
    getElementById:(id)=>body.children.find(e=>e.id===id),
    querySelector:()=>null,
    querySelectorAll:(sel)=>{ if(sel==='section.note-item') C.qsaFeed++; return sel==='section.note-item'?cards:[]; },
    addEventListener:(type,fn)=>{ (events[type]||=[]).push(fn); },
    elementFromPoint(x,y){ C.efp++; if(x<0||y<0||x>=1000||y>=800) return null; return cards.find(c=>c.isConnected&&x>=c.rect.left&&x<c.rect.right&&y>=c.rect.top&&y<c.rect.bottom)||body; },
  };
  const context = {
    document, location, URL, console,
    window:{ innerWidth:1000, innerHeight:800, matchMedia:()=>({matches:false}), addEventListener:document.addEventListener },
    getComputedStyle:(el)=>{ C.computed++; return { display: el.hidden?'none':'block', opacity: el.opacity??'1', visibility:'visible' }; },
    MutationObserver: class { constructor(fn){ this.fn=fn; observers.push(this);} observe(t,o){ this.options=o; } },
    ResizeObserver: class { constructor(fn){ this.fn=fn; } observe(){ C.roObserve++; } unobserve(){ C.roUnobserve++; } },
    setTimeout:(fn)=>{ const id=next++; timers.set(id,fn); return id; },
    clearTimeout:(id)=>timers.delete(id),
    setInterval:(fn)=>{ intervals.push(fn); },
    GM_openInTab:(u,o)=>opened.push({url:u,options:o}),
  };
  vm.runInNewContext(source, context);
  const f = { C, opened, events, document,
    add(id,x,y,w=150,h=200){ const c=new Element('section'); c.rect={left:x,top:y,right:x+w,bottom:y+h}; c.anchor=c.appendChild(new Element('a')); c.anchor.attrs.href='/discovery/item/'+id+'?xsec_token=t'; body.appendChild(c); cards.push(c); return c; },
    settle(rounds=3){ for(let i=0;i<rounds;i++){ const jobs=[...timers.values()]; timers.clear(); jobs.forEach(fn=>fn()); } },
    event(type){ for(const fn of events[type]||[]) fn({}); },
    mutate(target=body){ for(const o of observers) o.fn([{type:'attributes', target, addedNodes:[], removedNodes:[]}]); },
    mutateAdded(node){ for(const o of observers) o.fn([{type:'childList', target:body, addedNodes:[node], removedNodes:[]}]); },
    tick(){ intervals.forEach(fn=>fn()); },
    badges(){ return document.getElementById('rnk-feed-keys')?.children||[]; },
    reset(){ for(const k in C) C[k]=0; },
    press(key){ const e={key,target:body,prevented:false,stopPropagation(){},preventDefault(){this.prevented=true;}}; for(const fn of events.keydown||[]) fn(e); return e; },
  };
  return f;
}
// Busy feed: 370 offscreen cards + 30 visible.
const f = fixture();
for (let i=0;i<370;i++) f.add('off'+i, (i%5)*180, 900+Math.floor(i/5)*220);
for (let i=0;i<30;i++) f.add('vis'+i, (i%5)*180, Math.floor(i/5)*130);
f.event('scroll'); f.settle();
console.log('settled badges:', f.badges().length);
f.reset();
for (let i=0;i<100;i++) f.mutate();
console.log('100 unrelated body mutations      -> feed scans(QSA):', f.C.qsaFeed, 'rects:', f.C.rect, 'computed:', f.C.computed, 'elementFromPoint:', f.C.efp);
f.reset();
for (let i=0;i<10;i++) f.tick();
console.log('10 idle poll ticks (snapshot set) -> feed scans(QSA):', f.C.qsaFeed, 'rects:', f.C.rect);
f.reset();
for (let i=0;i<60;i++) f.event('scroll');
f.settle();
console.log('60 scroll events + settle         -> feed scans(QSA):', f.C.qsaFeed, 'rects:', f.C.rect, 'badge createElement:', f.C.create, 'RO unobserve:', f.C.roUnobserve);
f.reset();
f.press('j'); // reserved key, can never open a badge
console.log("press reserved 'j'                -> feed scans(QSA):", f.C.qsaFeed, 'rects:', f.C.rect);
f.reset();
const card = f.add('newvis', 10, 10);
f.mutateAdded(card);
f.settle();
console.log('1 relevant added-card mutation    -> feed scans(QSA):', f.C.qsaFeed, 'badges now:', f.badges().length);
f.reset();
f.press('a');
console.log("press badged 'a' (must scan+open) -> feed scans(QSA):", f.C.qsaFeed, 'opened:', f.opened.length);
