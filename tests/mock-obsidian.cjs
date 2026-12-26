'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');
const {source} = require('../src/bundle.cjs');
const fs = require('node:fs');
const path = require('node:path');
const snapshot = data => data == null ? data : JSON.parse(JSON.stringify(data));
// Seed a new memory store for each run. The sample files are read only.
function sample(){
  return JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/photography.json'),'utf8'));
}
// Model just the DOM used by these handlers, including Enter bubbling to the form.
class Element {
  constructor(tag,doc){
    Object.assign(this,{tag,tagName:tag.toUpperCase(),ownerDocument:doc,children:[],
      dataset:{},attrs:{},className:'',listeners:{},value:'',validity:{valid:true},
      style:{setProperty(k,v){this[k]=String(v);}},content:''});
    const tokens=()=>new Set(this.className.split(/\s+/).filter(Boolean));
    this.classList={
      contains:k=>tokens().has(k),
      add:k=>{this.className=[...tokens().add(k)].join(' ');},
      remove:k=>{const set=tokens();set.delete(k);this.className=[...set].join(' ');},
      toggle:(k,on=!tokens().has(k))=>{this.classList[on?'add':'remove'](k);return !!on;}
    };
  }
  get textContent(){return this.content+this.children.map(c=>c.textContent).join('');}
  set textContent(s){this.content=String(s);}
  get isConnected(){return this.tag==='main'||!!this.parentElement?.isConnected;}
  get valueAsNumber(){return Number(this.value);}
  setAttribute(k,v){this.attrs[k]=String(v);}
  getAttribute(k){return this.attrs[k]??null;}
  appendChild(c){c.parentElement=this;this.children.push(c);return c;}
  append(...values){for(const v of values)if(typeof v==='string')this.content+=v;else this.appendChild(v);}
  remove(){const p=this.parentElement;if(p)p.children=p.children.filter(x=>x!==this);this.parentElement=null;}
  replaceChildren(...values){for(const c of this.children)c.parentElement=null;this.children=[];this.append(...values);}
  contains(node){return this.all().includes(node);}
  focus(){
    const doc=this.ownerDocument;
    if(doc.activeElement===this)return;
    const old=doc.activeElement;doc.activeElement=this;
    old?.dispatch('blur');this.dispatch('focus');
  }
  select(){this.setSelectionRange(0,this.value.length);}
  setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;}
  setRangeText(text,a,b){this.value=this.value.slice(0,a)+text+this.value.slice(b);this.setSelectionRange(a+text.length,a+text.length);}
  all(){return [this,...this.children.flatMap(c=>c.all())];}
  matches(selector){
    if(selector.includes(','))return selector.split(',').some(s=>this.matches(s.trim()));
    if(selector.endsWith(':focus'))return this===this.ownerDocument.activeElement&&this.matches(selector.slice(0,-6));
    return selector.startsWith('.')?this.classList.contains(selector.slice(1)):this.tag===selector;
  }
  querySelectorAll(selector){return this.all().slice(1).filter(el=>el.matches(selector));}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  closest(selector){return this.matches(selector)?this:this.parentElement?.closest(selector);}
  addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
  dispatch(type,options={}){
    const event={target:this,preventDefault(){this.defaultPrevented=true;},
      stopPropagation(){this.stopped=true;},...options};
    this.ownerDocument.capture?.(type,event);
    for(let n=this;n&&!event.stopped;n=n.parentElement){
      event.currentTarget=n;
      for(const listener of n.listeners[type]||[])listener(event);
    }
    return event;
  }
}

async function launch(store=sample(),today='2026-12-21',bundle=source(),mac=true){
  const captures={},globalKeys=[];
  const doc={createElement:tag=>new Element(tag,doc),addEventListener:(type,fn)=>{(captures[type]??=[]).push(fn);}};
  // Emulate view-scope routing before the plugin's later DOM listener.
  class Scope {
    constructor(parent){this.parent=parent;this.handlers=[];}
    register(mods,key,handler){const ref={mods,key,handler};this.handlers.push(ref);return ref;}
    unregister(ref){this.handlers=this.handlers.filter(h=>h!==ref);}
    handle(e){
      const match=this.handlers.find(h=>{
        const meta=h.mods.includes('Mod')&&mac;
        return (meta?e.metaKey&&!e.ctrlKey:e.ctrlKey&&!e.metaKey)&&!e.shiftKey&&!e.altKey&&
          h.key.toLowerCase()===e.key.toLowerCase();
      });
      if(match)return match.handler(e);
      return this.parent?.handle(e);
    }
  }
  const notices=[],links=[],writes=[],folders=new Set(),events={};
  for(const file of Object.keys(store.files)){
    const parts=file.split('/');
    while(parts.pop()&&parts.length)folders.add(parts.join('/'));
  }
  const app={
    vault:{
      on:(name,fn)=>{events[name]=fn;return {};},
      getMarkdownFiles:()=>Object.keys(store.files).map(path=>({path})),
      getFileByPath:path=>Object.hasOwn(store.files,path)?{path}:null,
      getAbstractFileByPath:path=>folders.has(path)||Object.hasOwn(store.files,path)?{path}:null,
      createFolder:async path=>{
        assert.ok(!folders.has(path)&&!Object.hasOwn(store.files,path));
        if(path.includes('/'))assert.ok(folders.has(path.slice(0,path.lastIndexOf('/'))));
        folders.add(path);
      },
      read:async f=>store.files[f.path],
      create:async(path,raw)=>{
        assert.ok(!Object.hasOwn(store.files,path));
        assert.ok(folders.has(path.slice(0,path.lastIndexOf('/'))));
        writes.push(path);store.files[path]=raw;return {path};
      },
      process:async(f,transform)=>{
        const updated=transform(store.files[f.path]);
        assert.equal(typeof updated,'string');
        writes.push(f.path);store.files[f.path]=updated;
      }
    },
    workspace:{openLinkText:async(...args)=>{links.push(args);}}
  };
  let makeView,processor;const ribbon={},commands={};
  app.scope=new Scope();
  app.scope.register(['Mod'],'K',()=>{globalKeys.push('editor:insert-link');return false;});
  const obsidian={
    Scope,Platform:{isMacOS:mac,isIosApp:false},
    ItemView:class{constructor(){this.app=app;this.contentEl=doc.createElement('main');} registerEvent(){} registerDomEvent(t,...args){t.addEventListener(...args);}},
    Plugin:class{
      constructor(){this.app=app;}
      async loadData(){return snapshot(store.config);}
      async saveData(value){store.config=snapshot(value);}
      registerView(type,factory){makeView=factory;}
      registerMarkdownCodeBlockProcessor(lang,cb){assert.equal(lang,'chosen-hours');processor=cb;} addRibbonIcon(icon,name,cb){ribbon[name]=cb;} addCommand(cmd){commands[cmd.id]=cmd.callback;}
    },
    setIcon(element,name){element.iconName=name;},
    Notice:class{constructor(message){notices.push(message);}}
  };
  class Clock extends Date{constructor(...args){super(...(args.length?args:[today+'T12:00:00']));}}
  const context={module:{exports:{}},Date:Clock,URL,setTimeout,clearTimeout,crypto:{randomUUID},
    require:id=>{assert.equal(id,'obsidian');return obsidian;}};
  vm.runInNewContext(bundle,context);
  const plugin=new context.module.exports();
  await plugin.onload();
  if(!makeView)return {plugin,store,notices,writes,commands};
  const view=makeView({});
  doc.capture=(type,event)=>{
    if(type==='keydown'&&view.scope.handle(event)===false){event.preventDefault();event.stopPropagation();}
    for(const handle of captures[type]||[])handle(event);
  };
  doc.body=doc.createElement('body');
  app.workspace.activeLeaf={view};
  await view.onOpen();
  const root=view.contentEl;
  app.workspace.getLeavesOfType=()=>[{view}];
  app.workspace.revealLeaf=async()=>{};
  const launchButton=source=>{
    const home=doc.createElement('main');
    processor(source,home);
    return home.querySelector('button');
  };
  const find=(label,parent=root)=>parent.all().find(n=>!n.hidden&&
    (n.attrs['aria-label']===label||(n.tag==='button'&&n.textContent===label)));
  function get(label,parent){
    const n=find(label,parent);
    assert.ok(n,'Missing '+label+' '+(root.querySelector('.lw-error')?.textContent||''));
    return n;
  }
  async function fire(el,type,detail,expected){
    assert.ok(el.isConnected&&!el.disabled&&!el.hidden,'Inactive control '+el.attrs['aria-label']);
    const e=el.dispatch(type,detail);
    if(type==='keydown'&&detail.key==='Enter'&&!e.defaultPrevented){
      el.closest('form')?.dispatch('submit');
    }
    await new Promise(resolve=>setImmediate(resolve));
    await view.pending;
    if(expected)assert.match(notices.shift()||'',expected);
    assert.deepEqual(notices,[]);
    assert.equal(root.querySelector('.lw-error')?.textContent||'','');
    return e;
  }
  const click=(label,parent)=>fire(get(label,parent),'click');
  const press=(label,key,value)=>{
    const input=get(label);
    if(value!==undefined){input.value=value;input.dispatch('input');}
    return fire(input,'keydown',{key});
  };
  const group=name=>root.querySelectorAll('.lw-group').find(g=>g.dataset.name===name);
  return {root,doc,view,app,plugin,folders,events,notices,ribbon,commands,globalKeys,store,links,writes,get,find,click,press,fire,group,launchButton};
}

module.exports={launch,sample};
