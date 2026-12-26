const {Plugin,ItemView,Notice,Scope,Platform,setIcon} = require('obsidian');
const apple=Platform.isMacOS||Platform.isIosApp;
const TYPE='chosen-hours-view';
const ROOT='Chosen Hours';
// Keep stored link keys relative so a vault rename never breaks a pick.
function vaultPath(path){
  if(!/^(?:Weeks\/\d{4}-W\d{2}|Quarters\/\d{4}-Q[1-4])\.md$/.test(path))
    throw Error('Invalid planner note path.');
  return ROOT+'/'+path;
}
function requireLocation(file,path){
  if(file.path!==vaultPath(path))throw Error('The note moved. Refresh before saving.');
}
const dayLabels=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const DAY=86400000;
const isoDay=d=>d.toISOString().slice(0,10);
function localToday(){
  const d=new Date();
  return new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));
}
const plus=(d,n)=>new Date(+d+n*DAY);
const monday=d=>plus(d,-((d.getUTCDay()+6)%7));
function weekID(m){
  const year=plus(m,3).getUTCFullYear();
  const first=monday(new Date(Date.UTC(year,0,4)));
  return year+'-W'+String(1+Math.round((m-first)/DAY/7)).padStart(2,'0');
}
const weekDates=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const weekLabel=m=>weekDates.formatRange(m,plus(m,6));
const notePath=m=>'Weeks/'+weekID(m)+'.md';
const folded=s=>s.trim().toLowerCase();
function el(parent,tag,cls,text){
  const node=parent.ownerDocument.createElement(tag);
  if(cls)node.className=cls;
  if(text!==undefined)node.textContent=text;
  parent.appendChild(node);return node;
}
function report(error){new Notice('Chosen Hours · '+(error?.message||String(error)),6000);}
function button(parent,label,run,cls='lw-link',icon){
  const b=el(parent,'button',cls,icon?undefined:label);
  b.type='button';
  if(icon){setIcon(b,icon);b.setAttribute('aria-label',label);}
  b.addEventListener('click',e=>{e.preventDefault();Promise.resolve().then(run).catch(report);});
  return b;
}
function groupDrag(node,index,stack,commit){
  let drag;
  node.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||drag)return;
    const rows=Array.from(stack.children);
    drag={rows,boxes:rows.map(r=>r.getBoundingClientRect()),id:e.pointerId,y:e.clientY,to:index};
    node.setPointerCapture(e.pointerId);
  });
  function update(e){
    if(!drag||drag.id!==e.pointerId)return;
    const {rows,boxes,y}=drag;
    const home=boxes[index],dy=Math.max(boxes[0].top-home.top,Math.min(boxes.at(-1).bottom-home.bottom,e.clientY-y));
    if(Math.abs(dy)<4&&!drag.active)return;
    drag.active=true;rows[index].classList.add('lw-lift');
    let dest=index;
    while(dest+1<boxes.length&&dy>0&&home.bottom+dy>boxes[dest+1].top+boxes[dest+1].height/2)dest++;
    while(dest>0&&dy<0&&home.top+dy<boxes[dest-1].top+boxes[dest-1].height/2)dest--;
    drag.to=dest;
    rows.forEach((row,i)=>{
      const move=i===index?dy:i>index&&i<=dest?-home.height:i<index&&i>=dest?home.height:0;
      row.style.transform=move?'translateY('+move+'px)':'';
    });
  }
  function finish(e,apply){
    if(!drag||drag.id!==e.pointerId)return;
    if(apply)update(e);
    const {rows,to,id}=drag;drag=null;
    if(node.hasPointerCapture(id))node.releasePointerCapture(id);
    rows.forEach(r=>{r.style.transform='';r.classList.remove('lw-lift');});
    if(apply&&to!==index)commit(to).catch(report);
  }
  node.addEventListener('pointermove',update);
  node.addEventListener('pointerup',e=>finish(e,true));
  for(const event of ['pointercancel','lostpointercapture'])node.addEventListener(event,e=>finish(e,false));
}
const clock=n=>[Math.floor(n/60),n%60].map(x=>String(x).padStart(2,'0')).join(':');
const links=/\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi;
const unescapeLabel=s=>s.replace(/\\([<>_])/g,'$1');
const clean=s=>unescapeLabel(s.replace(links,(_,path,title,caption)=>caption||title||path));
function taskLabel(parent,raw,app,path,editable=false){
  let offset=0,editTarget=null;
  function plain(text){
    const value=unescapeLabel(text);
    // A keyboard edit target must never wrap a link. Use the first piece
    // of ordinary text, leaving every anchor independently focusable.
    if(editable&&!editTarget&&value.trim())editTarget=el(parent,'span','lw-task-text',value);
    else parent.append(value);
  }
  for(const m of raw.matchAll(links)){
    plain(raw.slice(offset,m.index));
    const link=el(parent,'a',m[4]?'external-link':'internal-link',m[3]||m[2]||m[1]);
    link.href=m[4]||'#';
    if(m[4]){link.target='_blank';link.rel='noopener noreferrer';}
    link.title=m[4]||m[1];
    link.addEventListener('click',e=>{
      // Leave web navigation to the host. Only wiki links need a router.
      e.stopPropagation();
      if(m[1]){
        e.preventDefault();
        app.workspace.openLinkText(m[1],vaultPath(path),!!(e.metaKey||e.ctrlKey)).catch(report);
      }
    });
    offset=m.index+m[0].length;
  }
  plain(raw.slice(offset));
  return editTarget;
}
const listed=week=>week.groups.flatMap(g=>g.tasks.map(t=>({...t,name:g.name})));
const {itemKey}=carryModel;
function withIndent(raw){
  const week=weekModel.parse(raw),lines=raw.split(/\r\n|\n|\r/);
  for(const group of week.groups)for(const task of group.tasks){
    const spaces=lines[task.line].match(/^[ \t]*/)[0].replace(/\t/g,'    ').length;
    task.level=spaces?Math.min(4,Math.ceil(spaces/4)):0;
  }
  return week;
}
const blank=path=>path.startsWith('Quarters/')?quarterModel.blankQuarter():weekModel.blankWeek();
function weekStart(path){
  const match=/^Weeks\/(\d{4})-W(\d{2})\.md$/.exec(path);
  if(!match)return;
  const first=monday(new Date(Date.UTC(Number(match[1]),0,4)));
  const date=plus(first,7*(Number(match[2])-1));
  if(notePath(date)===path)return date;
}
// Add or move the task in one Markdown transaction, keeping other lines untouched.
function setTask(raw,prior,name,text){
  const week=weekModel.parse(raw);
  if(listed(week).some(t=>t.line!==prior?.line&&folded(t.name)===folded(name)&&folded(t.text)===folded(text)))
    throw Error('That task is already in this category.');
  if(prior&&folded(name)===folded(prior.name))
    return weekModel.transform(raw,{...prior,kind:'renameTask',value:text});
  if(prior)raw=weekModel.transform(raw,{...prior,kind:'removeTask'});
  if(!week.groups.some(g=>folded(g.name)===folded(name)))
    raw=weekModel.transform(raw,{kind:'addGroup',name});
  raw=weekModel.transform(raw,{kind:'addTask',name,text,pickId:prior?.pickId});
  if(prior?.done){
    const added=listed(weekModel.parse(raw)).find(t=>t.text===text&&folded(t.name)===folded(name));
    raw=weekModel.transform(raw,{...added,kind:'toggle',done:true});
  }
  return raw;
}
class PlannerView extends ItemView{
  constructor(leaf,plugin){
    super(leaf);this.planner=plugin;this.base=monday(localToday());this.tab='week';
    this.rev=0;this.pending=Promise.resolve();this.writing=0;this.log=[];this.offset=0;
    this.showPrior=false;this.browse=false;this.initial=null;
    this.showCompleted=false;this.foldedGoals=new Set();
    this.scope=new Scope(this.app.scope);
    this.undoQueue=[];
    this.inlineForm=null;
  }
  bindLink(input){
    // Obsidian runs its active view's scope before editor:insert-link.
    // Only shadow the global binding while this exact input has focus.
    const enable=()=>{
      this.unbindLink?.();
      const handler=this.scope.register(['Mod'],'K',event=>{
        if(event.isComposing||input.ownerDocument.activeElement!==input||!input.isConnected)return;
        if(!event.repeat)this.insertLink(input);
        return false;
      });
      const release=()=>{
        if(this.unbindLink!==release)return;
        this.scope.unregister(handler);
        this.unbindLink=null;
      };
      this.unbindLink=release;
      input.addEventListener('blur',release,{once:true});
    };
    input.addEventListener('focus',enable);
  }
  insertLink(input){
    try{input.lwInsertLink();}catch(error){report(error);}
  }
  clearEditor(){
    this.unbindLink?.();
    this.inlineForm=null;
    this.cancelEditor=null;
  }
  getViewType(){return TYPE;}
  getDisplayText(){return 'Chosen Hours';}
  getIcon(){return 'calendar-range';}
  get src(){return notePath(this.base);}
  get dst(){return notePath(plus(this.base,7));}
  get date(){return this.tab==='next'||this.scheduleNext?plus(this.base,7):this.base;}
  get path(){return notePath(this.date);}
  get currentQuarter(){
    const today=localToday(),date=+monday(today)===+this.date?today:this.date;
    const start=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+3*this.offset,1));
    return quarterModel.quarterFor(isoDay(start));
  }
  get quarter(){return this.currentQuarter.path;}
  get store(){return this.planner.state.live;}
  async onOpen(){
    this.undoClosed=false;
    this.contentEl.classList.add('lw-container');
    this.root=el(this.contentEl,'div','lw-planner');
    const doc=this.root.ownerDocument;
    // Capture the completed click, not blur or pointerdown. A click within
    // the URL prompt stays in the same editor. The outside target still acts.
    this.registerDomEvent(doc,'click',event=>{
      const form=this.inlineForm;
      if(!form?.isConnected||event.composedPath?.().includes(form)||form.contains(event.target))return;
      this.cancelEditor?.();
    },true);
    const shortcuts=e=>{
      if(e.isComposing||e.defaultPrevented||e.altKey||e.shiftKey||!(e.metaKey||e.ctrlKey))return;
      const target=e.target;
      const inside=target.closest?.('.lw-planner')===this.root;
      const active=this.app.workspace.activeLeaf?.view===this;
      if(!inside&&!(active&&target===doc.body))return;
      const key=e.key?.toLowerCase();
      if(key==='k'&&target.lwInsertLink){
        e.preventDefault();e.stopPropagation();e.stopImmediatePropagation?.();
        if(!e.repeat)this.insertLink(target);
      }else if(key==='z'&&this.log.length&&!this.undoClosed){
        if((e.metaKey&&(!apple||e.ctrlKey))||(this.app.workspace.activeLeaf&&!active))return;
        if(target.isContentEditable||target.tagName==='TEXTAREA'||target.tagName==='SELECT'||
          (target.tagName==='INPUT'&&!['button','checkbox','radio','submit'].includes(target.type)))return;
        if(this.root.querySelector('form'))return;
        e.preventDefault();e.stopPropagation();e.stopImmediatePropagation?.();
        this.undo().catch(report);
        return false;
      }
    };
    // Obsidian can dispatch through the active view before the DOM listener.
    // Both paths use the same guards, including defaultPrevented.
    this.undoKeys=[this.scope.register(['Mod'],'Z',shortcuts)];
    if(apple)this.undoKeys.push(this.scope.register(['Ctrl'],'Z',shortcuts));
    if(doc.defaultView)this.registerDomEvent(doc.defaultView,'keydown',shortcuts,true);
    else this.root.addEventListener('keydown',shortcuts);
    const update=(file,old)=>{
      const q=['quarter','next'].includes(this.tab)?this.quarter:null;
      if(this.writing||![this.src,this.dst,q,this.previousPath].some(s=>s&&(vaultPath(s)===file.path||vaultPath(s)===old)))return;
      clearTimeout(this.refreshTimer);
      this.refreshTimer=setTimeout(()=>{
        if(!this.root?.isConnected||this.root.querySelector('form,input:focus'))return;
        this.render();
      },200);
    };
    for(const event of ['modify','create','delete','rename'])this.registerEvent(this.app.vault.on(event,update));
    await this.render();
  }
  async onClose(){
    this.undoClosed=true;this.undoQueue=[];
    for(const handler of this.undoKeys)this.scope.unregister(handler);
    this.clearEditor();this.rev++;clearTimeout(this.refreshTimer);this.contentEl.replaceChildren();
  }
  async go(tab,base=this.base,initial=null){
    await this.pending;
    // Keep the displayed board when following its action across a quarter
    // boundary. Ordinary week navigation derives a fresh quarter.
    const keepBoard=+base===+this.base&&['quarter','next'].includes(tab)&&
      ['quarter','next'].includes(this.tab)&&!initial;
    const selected=keepBoard?this.currentQuarter.id:null;
    this.scheduleNext=tab==='blocks'&&initial?.tab==='next';
    this.tab=tab;this.base=base;this.offset=initial?.offset||0;this.initial=initial;
    if(selected){
      const serial=id=>4*Number(id.slice(0,4))+Number(id.at(-1));
      this.offset=serial(selected)-serial(this.currentQuarter.id);
    }
    this.showPrior=false;this.browse=false;
    if(this.contentEl)this.contentEl.scrollTop=0;
    await this.render();
  }
  weeks(){
    return (this.app.vault.getMarkdownFiles?.()||[])
      .filter(f=>f.path.startsWith(ROOT+'/'))
      .map(f=>weekStart(f.path.slice(ROOT.length+1))).filter(Boolean).sort((a,b)=>b-a);
  }
  async read(path){
    const file=this.app.vault.getFileByPath(vaultPath(path));
    return file?this.app.vault.read(file):blank(path);
  }
  async file(path){
    const vault=this.app.vault,existing=vault.getFileByPath(vaultPath(path));
    if(existing)return existing;
    for(const folder of [ROOT, ROOT+'/'+path.split('/')[0]]){
      if(!vault.getAbstractFileByPath(folder))await vault.createFolder(folder);
    }
    return vault.getFileByPath(vaultPath(path))||vault.create(vaultPath(path),blank(path));
  }
  async openFile(path){
    await this.pending;
    await this.app.workspace.getLeaf('tab').openFile(await this.file(path));
  }
  enqueue(run){
    // Multiple views share the same plugin data. Serialize across panes.
    const next=(this.planner.pending||this.pending).then(run);
    this.planner.pending=this.pending=next.catch(()=>{});return next;
  }
  async checkData(){
    const disk=await this.planner.loadData();
    if(JSON.stringify({...disk,live:disk?.live||{}})!==JSON.stringify(this.planner.state))
      throw Error('Chosen Hours data changed outside this view. Reopen the plugin to load it.');
  }
  async saveState(changes){
    await this.checkData();
    const state=this.planner.state;
    const live={...this.store,plannerSchema:1,...changes};
    await this.planner.saveData({...state,live});
    Object.assign(this.store,live);
  }
  record(entry){
    this.log.push(entry);
    if(this.log.length>50)this.log.shift();
    this.drawUndo();
  }
  async persistLinks(path,file,before,after,changes){
    // Markdown and plugin data cannot be written atomically. Compensate
    // only if the edited note is still exactly the version we just wrote.
    try{await this.saveState({links:changes});}
    catch(error){
      await this.app.vault.process(file,current=>{
        requireLocation(file,path);
        if(current!==after)throw Error('Note changed during the save. Review the note and task links.');
        return before;
      });
      throw error;
    }
  }
  // Vault.process is atomic on one note only. Preflight every snapshot,
  // compare again inside each write and compensate in reverse on failure.
  async applyBatch(notes,links,undo=false){
    const vault=this.app.vault,applied=[];
    const expected=undo?'The note has changed. Undo cancelled.':'The plan changed. Refresh and try again.';
    const readFile=path=>{
      const file=vault.getFileByPath(vaultPath(path));
      if(!file)throw Error('Missing note '+path+'. No replacement was created.');
      return file;
    };
    const write=async({path,before,after})=>{
      const file=readFile(path);
      await vault.process(file,current=>{
        if(file.path!==vaultPath(path)||current!==before)throw Error(expected);
        return after;
      });
    };
    await this.checkData();
    for(const {path,before} of notes){
      if(await vault.read(readFile(path))!==before)throw Error(expected);
    }
    try{
      for(const row of notes){
        if(row.before===row.after)continue;
        await write(row);
        applied.push(row);
      }
      for(const {path,after} of notes){
        if(await vault.read(readFile(path))!==after)throw Error(expected);
      }
      if(links)await this.saveState({links});
      else await this.checkData();
    }catch(error){
      const failed=[];
      for(const {path,before,after} of applied.reverse()){
        try{await write({path,before:after,after:before});}
        catch{failed.push(path);}
      }
      if(failed.length)throw Error('A concurrent edit prevented rollback. Check '+failed.join(', ')+' and the linked notes.');
      throw error;
    }
  }
  async bindPick(path,op,associate){
    const {quarter:q,candidate,sourceId}=op,oldLinks=this.store.links||{};
    const file=this.app.vault.getFileByPath(vaultPath(q.path));
    if(!file||await this.app.vault.read(file)!==q.raw)
      throw Error('The quarterly plan changed. Review it and pick again.');
    const sourceAfter=quarterModel.bind(q.raw,candidate,sourceId);
    const before=await this.read(path),model=weekModel.parse(before);
    const row=carryModel.board(path,model,q,oldLinks,clean).get(candidate.line);
    const confirm=op.kind==='confirmSource';
    if(!row||row.id!==candidate.id||row.isGoal!==candidate.isGoal||row.blocked||row.name!==candidate.name||row.text!==candidate.text||
      (confirm?(!row.legacy||row.copy?.pickId!==candidate.copy.pickId||row.copy.text!==candidate.copy.text):
        (row.copy||row.name!==op.task.name||row.text!==op.task.text)))
      throw Error('The week changed. Review the remaining items.');
    const after=confirm?before:weekModel.transform(before,{kind:'pick',...op.task});
    if(!confirm&&after===before)throw Error('That item is already on the list.');
    const links={...oldLinks};associate(links);
    if(!confirm)await this.file(path);
    const notes=[{path:q.path,before:q.raw,after:sourceAfter},{path,before,after}];
    await this.applyBatch(notes,links);
    this.record({path,notes,oldLinks,newLinks:links,kind:op.kind});
    return {before,after};
  }
  async completeWeekly(path,op){
    const vault=this.app.vault,file=vault.getFileByPath(vaultPath(path));
    if(!file)throw Error('The week moved. Refresh before checking this task.');
    const before=await vault.read(file),after=weekModel.transform(before,op);
    if(before===after)return {before,after};
    const links=this.store.links||{},notes=[{path,before,after}];
    const ref=carryModel.sourceRef(links,op);
    let warning='';
    if(ref){
      try{
        const owned=carryModel.plan(path,weekModel.parse(before),null,links).owned;
        if(op.text.includes('%%lw-pick:')||!owned.has(op.pickId)||before.split('%%lw-pick:'+op.pickId+'%%').length!==2)
          throw Error('Weekly copy marker is ambiguous.');
        const quarter=vault.getFileByPath(vaultPath(ref.path));
        if(!quarter)throw Error('The original quarter note is missing.');
        const raw=await vault.read(quarter),updated=quarterModel.complete(raw,ref.id,ref.isGoal);
        if(updated!==raw)notes.push({path:ref.path,before:raw,after:updated});
      }catch(error){warning=error.message||'The original source could not be verified.';}
    }else if(links['vision:'+op.pickId]!==undefined||links['step:'+op.pickId]!==undefined||
             op.pickId.split(':')[0].includes('-Q')||links['pick:'+op.pickId]===undefined){
      warning='Source unverified. Check the original quarter or confirm an older link in Plan next week.';
    }
    await this.applyBatch(notes);
    this.record({path,notes,oldLinks:links,newLinks:links,kind:notes.length>1?(ref.isGoal?'completeGoal':'completeBoth'):'toggle'});
    if(warning)new Notice('Chosen Hours · Checked this week only. '+warning,8000);
    return {before,after};
  }
  edit(path,op,associate,kind=op.kind){
    return this.enqueue(async()=>{
      this.writing++;
      try{
        if(['pickGoal','pickStep','confirmSource'].includes(op.kind))return await this.bindPick(path,op,associate);
        if(op.kind==='toggle'&&op.done&&op.pickId)return await this.completeWeekly(path,op);
        let before,after;
        if(associate)await this.checkData();
        if(op.kind==='pickMany'&&await this.read(op.prior.path)!==op.prior.raw)
          throw Error('The earlier week changed. Pick again.');
        const transform=raw=>{
          if(op.pickId&&['removeTask','unpick'].includes(op.kind)&&
            (op.text.includes('%%lw-pick:')||!carryModel.plan(path,weekModel.parse(raw),null,this.store.links).owned.has(op.pickId)||
             raw.split('%%lw-pick:'+op.pickId+'%%').length!==2))
            throw Error('Ambiguous weekly copy marker. Check the week before removing it.');
          if(op.kind==='pickMany'){
            const {available}=carryModel.plan(path,weekModel.parse(raw),op.prior,this.store.links);
            const current=new Set(available.map(t=>itemKey(path,t)));
            if(op.tasks.some(t=>!current.has(itemKey(path,t))))
              throw Error('The week changed. Review the remaining tasks and pick again.');
          }
          before=raw;
          if(op.kind==='unpick'&&op.boardSource){
            const model=weekModel.parse(raw),copy=listed(model).find(t=>t.pickId===op.pickId);
            const source=carryModel.vision(this.store.links,copy);
            if(JSON.stringify(source)!==op.boardSource||!carryModel.plan(path,model,null,this.store.links).owned.has(op.pickId))
              throw Error('The copy changed. Review the week again.');
            after=weekModel.transform(raw,op);
          }else if(typeof op==='function')after=op(raw);
          else after=(path.startsWith('Quarters/')?quarterModel:weekModel).transform(raw,op);
          return after;
        };
        // A goal action must never recreate a moved or deleted note.
        const existingOnly=['removeGoal','restoreGoal','toggleGoal'].includes(op.kind);
        const file=existingOnly?this.app.vault.getFileByPath(vaultPath(path)):await this.file(path);
        if(!file)throw Error('The quarter note moved or was deleted. Refresh before trying again.');
        await this.app.vault.process(file,current=>{
          requireLocation(file,path);
          return transform(current);
        });
        const oldLinks=this.store.links||{};
        if(associate&&before!==after){
          const links={...oldLinks};
          associate(links);
          if(JSON.stringify(oldLinks)!==JSON.stringify(links))await this.persistLinks(path,file,before,after,links);
        }
        if(before!==after)this.record({path,before,after,oldLinks,newLinks:this.store.links||{},kind});
        return {before,after};
      }finally{this.writing--;}
    });
  }
  drawUndo(){
    if(!this.undoHost)return;
    this.undoHost.replaceChildren();
    const entry=this.log.at(-1);
    if(!entry)return;
    const labels={removeTask:'Delete task',removeGoal:'Remove goal',restoreGoal:'Restore goal',pickMany:'Pick tasks',pickStep:'Pick step',
      unpick:'Unpick',removeGroup:'Delete category',move:'Reorder',addGroup:'Add category',count:'Focus count',
      toggle:'Task status',completeBoth:'Task and quarter step',confirmSource:'Confirm source',
      pickGoal:'Pick goal',completeGoal:'Task and quarter goal',
      renameTask:'Edit task',addTask:'Add task',blocks:'Time blocks',
      addGoal:'Add goal',renameGoal:'Edit goal',toggleGoal:'Goal status',toggleStep:'Step status',
      addStep:'Add step',renameStep:'Edit step',removeStep:'Delete step'};
    const label=labels[entry.kind]||'Change';
    const where=entry.path?.split('/').pop().replace('.md','')||weekID(entry.week);
    const undo=button(this.undoHost,'Undo',()=>this.undo(entry),'lw-link');
    undo.title='Undo '+label.toLowerCase()+' · '+where+(apple?' · ⌘Z / Ctrl+Z':' · Ctrl+Z');
    el(this.undoHost,'small','lw-dim',label+' · '+where);
  }
  async undo(entry=this.log.at(-1-this.undoQueue.length)){
    // Reserve each previously saved action now, even during a slow vault write.
    // A click on a stale Undo button must never select a different action.
    const queue=this.undoQueue;
    if(!entry||this.undoClosed||queue.includes(entry))return;
    queue.push(entry);
    return this.enqueue(async()=>{
      if(this.undoQueue!==queue)return;
      try{
        if(entry!==this.log.at(-1))throw Error('A later action was saved. Review it before undoing.');
        if(this.root.querySelector('form')){
          const form=this.root.querySelector('form');
          if(!form.lwBlank?.()||!this.cancelEditor?.())throw Error('Save or cancel the open editor before undoing.');
        }
        this.writing++;
        try{
          if(entry.kind==='blocks'){
            if(JSON.stringify(this.store.blocks)!==JSON.stringify(entry.after))
              throw Error('The calendar changed. Undo would overwrite it.');
            await this.saveState({blocks:entry.before});
          }else{
            const file=this.app.vault.getFileByPath(vaultPath(entry.path));
            if(!file)throw Error('This note has moved. Undo cancelled.');
            const links={...this.store.links};
            let changed=false;
            for(const key of new Set([...Object.keys(entry.oldLinks),...Object.keys(entry.newLinks)])){
              if(entry.oldLinks[key]===entry.newLinks[key])continue;
              if(links[key]!==entry.newLinks[key])throw Error('A task link changed. Undo cancelled.');
              if(entry.oldLinks[key]===undefined)delete links[key];else links[key]=entry.oldLinks[key];
              changed=true;
            }
            if(entry.notes){
              const reverse=entry.notes.slice().reverse().map(n=>({path:n.path,before:n.after,after:n.before}));
              await this.applyBatch(reverse,changed?links:undefined,true);
            }else{
              if(changed)await this.checkData();
              await this.app.vault.process(file,raw=>{
                requireLocation(file,entry.path);
                if(raw!==entry.after)throw Error('The note has changed. Undo would overwrite those changes.');
                return entry.before;
              });
              if(changed)await this.persistLinks(entry.path,file,entry.after,entry.before,links);
            }
          }
          this.log.pop();
        }finally{this.writing--;}
        queue.shift();
        if(!this.undoClosed)await this.render();
      }catch(error){
        // Stop the rest of this burst on conflict. Leave its history for retry.
        this.undoQueue=[];
        throw error;
      }
    });
  }
  async previous(date){
    // A missing week or one containing only focus counts is not a task source.
    const dates=this.weeks().filter(d=>d<date);
    if(this.tab==='next'&&!dates.some(d=>+d===+this.base))dates.unshift(this.base);
    for(const d of dates){
      const path=notePath(d),raw=await this.read(path);
      const tasks=listed(withIndent(raw));
      if(tasks.length)return {date:d,path,tasks,raw};
    }
  }
  async render(){
    const rev=++this.rev,date=this.date,board=this.tab==='quarter',path=this.path,q=this.currentQuarter;
    try{
      let week,prior,quarterError,priorError;
      if(!board)week=withIndent(await this.read(path));
      if(board||this.tab==='next'){
        try{q.raw=await this.read(q.path);q.areas=quarterModel.parseQuarter(q.raw).areas;}
        catch(e){quarterError=e;}
      }
      if(this.tab==='next'||(this.tab==='week'&&(this.showPrior||date>=monday(localToday())))){
        try{prior=await this.previous(date);}
        catch(e){priorError=e;}
      }
      if(this.rev!==rev)return;
      this.previousPath=prior?.path;
      this.clearEditor();
      const root=this.root;root.replaceChildren();root.classList.toggle('lw-calendar',this.tab==='blocks');
      root.classList.toggle('lw-planning',board||this.tab==='next'||this.showPrior);
      this.header(root,date);
      const panel=el(root,'div','lw-panel');
      if(this.tab==='blocks')this.drawBlocks(panel,week,date);
      else{
        if(board||this.tab==='next')this.drawQuarter(panel,q,week,path,quarterError);
        if(!board)this.drawWeek(panel,week,path,date,prior);
        if(priorError)el(panel,'p','lw-error','Previous tasks unavailable. '+priorError.message);
        if(this.tab==='week')this.drawFocus(panel,week,path);
      }
      this.status=el(root,'div','lw-status');this.status.setAttribute('aria-live','polite');
    }catch(e){
      if(this.rev!==rev)return;
      this.root.replaceChildren();this.header(this.root,date);
      el(this.root,'p','lw-error',e.message);
      button(this.root,'Open weekly note',()=>this.openFile(path));
      button(this.root,'Reload',()=>this.render());
    }
  }
  header(root,date){
    const bar=el(root,'div','lw-bar lw-period'),range=el(bar,'div','lw-row lw-range');
    const jump=d=>this.go(this.tab,d);
    button(range,'Previous week',()=>jump(plus(this.base,-7)),'lw-icon','chevron-left');
    const title=button(range,weekLabel(this.base),()=>this.setLibrary(!this.browse,'.lw-date'),'lw-link lw-date');
    title.title='Browse all weeks';
    button(range,'Following week',()=>jump(plus(this.base,7)),'lw-icon','chevron-right');
    const today=monday(localToday());
    if(+this.base!==+today)button(range,'Today',()=>jump(today));
    const weeks=button(range,'All weeks',()=>this.setLibrary(!this.browse),'lw-link lw-weeks');
    for(const b of [title,weeks])b.setAttribute('aria-expanded',String(this.browse));
    const nav=el(bar,'nav','lw-row lw-views');nav.setAttribute('aria-label','Chosen Hours');
    const tabs=el(nav,'div','lw-tabs');
    for(const [id,name] of [['week','Tasks'],['blocks','Time blocks'],['next','Plan next week'],['quarter','Quarter']]){
      const b=button(tabs,name,()=>this.go(id),'lw-nav');
      b.setAttribute('aria-pressed',String(this.tab===id));
    }
    if(this.tab!=='quarter')button(nav,'Open weekly note',()=>this.openFile(notePath(date)),'lw-icon','file-text');
    this.undoHost=el(root,'div','lw-row lw-undo');
    this.drawUndo();
    this.libraryHost=el(root,'div','lw-library-host');
    if(this.browse)this.drawLibrary(this.libraryHost,today,false);
    if(this.tab==='next'||this.scheduleNext){
      const target=el(root,'div','lw-bar lw-target');
      el(target,'strong','', (this.scheduleNext?'Scheduling for ':'Planning for ')+weekLabel(date));
      button(target,'Open week',async()=>{await this.pending;await this.file(notePath(date));await this.go('week',date);},'lw-link');
    }
  }
  // Disclosure only. Don't redraw the active planner tab on open or dismiss.
  setLibrary(open,trigger='.lw-weeks'){
    this.browse=open;
    for(const b of this.root.querySelectorAll('.lw-date,.lw-weeks'))b.setAttribute('aria-expanded',String(open));
    this.libraryHost.replaceChildren();
    if(open){
      this.libraryTrigger=trigger;
      this.drawLibrary(this.libraryHost,monday(localToday()),true);
    }else this.root.querySelector(this.libraryTrigger)?.focus();
  }
  drawLibrary(root,today,focus){
    const visit=async d=>{
      await this.go('week',d);
      this.root.querySelector('.lw-date')?.focus();
    };
    const library=el(root,'section','lw-library');
    library.setAttribute('aria-label','All weeks');
    library.addEventListener('keydown',e=>{
      if(e.key!=='Escape'||e.defaultPrevented||e.isComposing)return;
      e.preventDefault();e.stopPropagation();this.setLibrary(false);
    });
    const bar=el(library,'div','lw-bar');
    el(bar,'h3','','All weeks');
    const tools=el(bar,'div','lw-row lw-week-jump');
    const input=el(tools,'input');input.type='date';input.value=isoDay(this.base);
    // Planner paths require four-digit ISO week years.
    input.min='1000-01-01';input.max='9999-12-31';input.required=true;
    input.setAttribute('aria-label','Jump to a date');
    // Commit explicitly so editing one segment of the date can't navigate away.
    const jump=()=>{
      const value=input.value,d=new Date(value+'T00:00:00Z');
      if(!/^\d{4}-\d\d-\d\d$/.test(value)||value<input.min||value>input.max||!Number.isFinite(+d)||isoDay(d)!==value){
        input.focus();input.reportValidity?.();return;
      }
      const start=monday(d);
      if(!weekStart(notePath(start))){input.focus();report('Choose a date with a four-digit week year.');return;}
      return visit(start);
    };
    input.addEventListener('keydown',e=>{
      if(e.key!=='Enter'||e.isComposing||e.defaultPrevented)return;
      e.preventDefault();e.stopPropagation();Promise.resolve(jump()).catch(report);
    });
    button(tools,'Go',jump);
    button(tools,'Close weeks',()=>this.setLibrary(false),'lw-icon','x');
    const list=el(library,'div','lw-week-list');
    list.setAttribute('role','toolbar');
    list.setAttribute('aria-orientation','vertical');
    list.setAttribute('aria-label','Weeks, newest first');
    list.setAttribute('aria-description','Use Up or Down to move, Enter to open and Escape to close.');
    const stored=new Set(this.weeks().map(Number));
    const days=new Set([+this.base,+today,+plus(today,7),+plus(today,-7),...stored]);
    const rows=[];
    for(const ms of [...days].sort((a,b)=>b-a)){
      const d=new Date(ms),delta=(ms-today)/(7*DAY),dates=weekLabel(d);
      const label=delta===0?'This week':delta===1?'Next week':delta===-1?'Last week':'';
      const info=[label,!stored.has(ms)&&'Empty',weekID(d)].filter(Boolean).join(' · ');
      const row=button(list,dates,()=>visit(d),'lw-link lw-week-item');
      row.setAttribute('aria-label','Open '+weekID(d));
      row.setAttribute('aria-description',dates+' · '+info);
      row.setAttribute('aria-current',String(ms===+this.base));
      el(row,'small','lw-dim',info);
      row.tabIndex=ms===+this.base?0:-1;
      rows.push(row);
    }
    // One Tab stop even for years of history. Native buttons handle Enter and Space.
    let active=rows.find(row=>row.tabIndex===0);
    const move=row=>{
      active.tabIndex=-1;active=row;active.tabIndex=0;
      active.focus({preventScroll:true});
      active.scrollIntoView?.({block:'nearest'});
    };
    list.addEventListener('keydown',e=>{
      if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
      const i=rows.indexOf(e.target.closest('.lw-week-item'));
      if(i<0)return;
      const page=Math.max(1,Math.floor(list.clientHeight/rows[i].offsetHeight)||1);
      const dest={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:rows.length-1,PageUp:i-page,PageDown:i+page};
      if(!Object.hasOwn(dest,e.key))return;
      e.preventDefault();e.stopPropagation();
      move(rows[Math.max(0,Math.min(rows.length-1,dest[e.key]))]);
    });
    if(focus)move(active);
    else list.scrollTop=Math.max(0,active.offsetTop-(list.clientHeight-active.offsetHeight)/2);
  }
  drawBlocks(panel,week,date){
    const tasks=listed(week).filter(t=>!t.done).map(t=>({name:t.name,text:clean(t.text)}));
    const init=this.initial;this.initial=null;
    timeBlocks(panel,{monday:isoDay(date),today:isoDay(localToday()),tasks,data:this.store,
      model:blockModel,grid:blockGrid,setIcon,notice:report,
      initialTask:init?.task,initialBlock:init?.block,initialCategory:init?.category,
      managedUndo:true,categories:week.groups.map(g=>g.name),
      onReturn:()=>this.go(init?.tab||'week',init?.base||date,{offset:init?.offset||0}),
      // Display preferences are vault-wide. Keep them outside the calendar
      // snapshot so a later block undo cannot reset the user's hours.
      saveHours:(next,previous)=>this.enqueue(async()=>{
        const current=blockGrid.displayHours(this.store.displayHours);
        if(current.start!==previous.start||current.end!==previous.end)
          throw Error('Displayed hours changed in another view. Reopen the controls.');
        if(!blockGrid.validHours(next))throw Error('Invalid display hours.');
        await this.saveState({displayHours:next});
      }),
      save:(blocks,previous)=>this.enqueue(async()=>{
        if(JSON.stringify(previous)!==JSON.stringify(this.store.blocks??{rules:[],dates:{}}))
          throw Error('The calendar changed. Reopen this block.');
        await this.saveState({blocks});
        if(JSON.stringify(previous)!==JSON.stringify(blocks))this.record({kind:'blocks',before:previous,after:blocks,week:date});
      })
    });
  }
  editor(parent,{label,value='',save,remove,confirmRemove,caption,category,related=[],inline=false,details}){
    if(this.cancelEditor&&!this.cancelEditor())return;
    const form=el(parent,'form','lw-form');
    if(inline){this.inlineForm=form;parent.classList.add('lw-editing');}
    if(caption)el(form,'strong','lw-caption',caption);
    for(const t of related)el(form,'div','lw-caption lw-dim',(t.done?'✓ ':'○ ')+clean(t.text));
    const input=el(form,'input','lw-entry');
    input.type='text';input.value=value;input.required=true;input.placeholder=label;
    input.setAttribute('aria-label',label);
    const extras={};
    for(const [key,title,initial] of details||[]){
      const field=el(form,'label','lw-extra',title);
      const entry=el(field,'input','lw-entry');
      entry.setAttribute('aria-label',title);entry.type='text';entry.value=initial||'';entry.placeholder='Optional';
      extras[key]=entry;
    }
    let group;
    if(category!==undefined&&!inline){
      group=el(form,'input','lw-group-input');group.type='text';group.value=category;
      group.placeholder='Other';group.setAttribute('aria-label','Category');
    }
    form.lwBlank=()=>!value&&!input.value&&(!group||group.value===category)&&
      Object.values(extras).every(entry=>!entry.value);
    const submit=el(form,'button','mod-cta',value?'Save':'Add');submit.type='submit';
    if(label!=='Category name'){
      input.title='Select text and press ⌘K to insert a link';
      input.lwInsertLink=()=>{if(!submit.disabled)webLink.open(form,input,submit,el,button);};
      this.bindLink(input);
    }
    let saving=false;
    const cancel=()=>{
      if(saving)return false;
      this.clearEditor();
      form.remove();
      if(inline)parent.classList.remove('lw-editing');
      return true;
    };
    this.cancelEditor=cancel;
    button(form,'Cancel',cancel);
    const submitAction=async run=>{
      if(submit.disabled)return;
      saving=true;submit.disabled=true;
      try{
        const next=await run();
        if(!form.isConnected)return;
        await this.render();
        if(typeof next==='function')next();
      }catch(e){report(e);saving=false;submit.disabled=false;input.focus();}
    };
    let confirmation;
    if(remove)button(form,'Remove',()=>{
      if(submit.disabled||confirmation||!form.isConnected)return;
      if(!confirmRemove)return submitAction(remove);
      if(input.value!==value||details?.some(([key,,initial])=>extras[key].value!==(initial||'')))
        throw Error('Save or cancel your edits before removing this goal.');
      const ask=confirmation=el(form,'div','lw-confirm lw-row');
      form.classList.add('lw-confirming');
      ask.setAttribute('role','group');
      ask.setAttribute('aria-label',confirmRemove);
      el(ask,'span','',confirmRemove);
      const dismiss=()=>{
        form.classList.remove('lw-confirming');
        ask.remove();confirmation=null;input.focus();
      };
      const keep=button(ask,'Keep goal',dismiss);
      button(ask,'Remove goal',()=>{
        if(confirmation!==ask||!ask.isConnected)return;
        dismiss();
        return submitAction(remove);
      },'mod-warning');
      ask.addEventListener('keydown',e=>{
        if(e.key!=='Escape'||e.isComposing)return;
        e.preventDefault();e.stopPropagation();dismiss();
      });
      keep.focus();
    },'lw-link lw-remove');
    const commit=again=>{
      if(confirmation)return;
      const text=input.value.trim();
      if(!text){
        if(again&&!value&&category!==undefined)cancel();
        else input.focus();
        return;
      }
      const fields=Object.fromEntries(Object.entries(extras).map(([k,n])=>[k,n.value.trim()]));
      submitAction(()=>save(text,inline?category:group?.value.trim()||'Other',again,fields));
    };
    form.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();}
      if(e.key==='Enter'&&(e.target===input||e.target===group||Object.values(extras).includes(e.target))){
        e.preventDefault();e.stopPropagation();
        if(!e.repeat)commit(true);
      }
    });
    form.addEventListener('submit',e=>{e.preventDefault();commit(false);});
    input.focus();
    // Keep link markup visible and avoid overwriting the whole linked task
    // on the first keystroke.
    if(value&&!inline)input.select();
    return form;
  }
  goalEditor(box,q,name,goal){
    const path=q.path,count=goal?.steps?.length||0;
    const contents=[goal?.vision&&'vision',count&&count+(count===1?' step':' steps')].filter(Boolean).join(' and ');
    const revise=value=>links=>carryModel.reviseVision(links,path,name,goal,null,value);
    this.editor(box,{
      label:name+' goal',value:goal?.text,caption:name,
      details:[['vision','What success looks like',goal?.vision],...(!goal?[['first','First possible step']]:[])],
      save:(value,_category,_again,fields)=>goal?
        this.edit(path,{...goal,kind:'renameGoal',name,value,nextVision:fields.vision},revise(value)):
        this.edit(path,{kind:'addGoal',name,text:value,vision:fields.vision,first:fields.first}),
      confirmRemove:goal?'Remove “'+clean(goal.text)+'” from '+name+'? '+
        'This hides the goal'+(contents?' ('+contents+')':'')+' in Quarter and Plan next week. '+
        'Weekly tasks keep their links to the original note. Use Undo or Removed goals to restore.':null,
      remove:goal?async()=>{
        await this.edit(path,{...goal,kind:'removeGoal',name,snapshot:q.raw});
        return ()=>this.undoHost.querySelector('button')?.focus();
      }:null
    });
  }
  taskEditor(parent,path,category,task,goal,week){
    const related=goal?listed(week).filter(t=>this.store.links?.[itemKey(path,t)]===goal.id):[];
    this.editor(parent,{
      label:task?'Edit task':this.tab==='next'?'Task for next week':'Weekly task',
      value:task?.text,category,caption:goal?.text,related,inline:!!task,
      save:async(text,name,again)=>{
        await this.edit(path,raw=>setTask(raw,task,name,text),links=>{
          if(task)carryModel.revise(links,path,task,{name,text});
          if(goal)links[itemKey(path,{name,text})]=goal.id;
        },task?'renameTask':'addTask');
        if(again)return ()=>{
          const group=Array.from(this.root.querySelectorAll('.lw-group')).find(g=>folded(g.dataset.name)===folded(name));
          if(group&&this.path===path)this.taskEditor(group.querySelector('.lw-priorities')||group,path,group.dataset.name);
        }
      }
    });
  }
  stepEditor(box,path,name,goal,step){
    const revise=value=>links=>carryModel.reviseVision(links,path,name,goal,step,value);
    this.editor(box,{
      label:step?'Edit step':'New step',value:step?.text,caption:clean(goal.text),
      save:value=>step?this.edit(path,{...step,kind:'renameStep',name,goal,value},revise(value)):
        this.edit(path,{kind:'addStep',name,goal,text:value}),
      remove:step?()=>this.edit(path,{...step,kind:'removeStep',name,goal},revise()):null
    });
  }
  goalFlag(line,block,q,name,goal){
    const title=clean(goal.text),left=(goal.steps||[]).filter(s=>!s.done);
    const label=goal.done?'Reopen goal':'Complete goal';
    const needsConfirmation=!goal.done&&left.length>0;
    const guard=()=>{
      if(this.root.querySelector('form'))throw Error('Save or cancel the open editor before changing goal status.');
    };
    const save=async()=>{
      if(!block.isConnected||action.disabled)return;
      guard();
      action.disabled=true;
      try{
        // The checked count and the confirmation refer to the displayed revision.
        await this.edit(q.path,{...goal,name,kind:'toggleGoal',done:!goal.done,snapshot:q.raw});
        if(!block.isConnected)return;
        await this.render();
        if(this.tab!=='quarter'||this.quarter!==q.path)return;
        const card=Array.from(this.root.querySelectorAll('.lw-vision')).find(c=>c.dataset.goalLine===String(goal.line));
        const target=card?.querySelector('.lw-goal-symbol')||this.undoHost.querySelector('button');
        target?.focus();
        this.status.textContent=title+(goal.done?' reopened.':' completed. Undo is available.');
      }finally{action.disabled=false;}
    };
    // Use native button activation for Enter and Space. The title remains a separate editor.
    const action=button(line,label+' '+title,()=>{
      if(!block.isConnected||action.disabled)return;
      guard();
      if(!needsConfirmation)return save();
      const existing=block.querySelector('.lw-goal-confirm');
      if(existing)return existing.querySelector('button').focus();
      action.setAttribute('aria-expanded','true');
      const ask=el(block,'div','lw-confirm lw-row lw-goal-confirm');
      const question='Complete with '+left.length+' unfinished step'+(left.length===1?'':'s')+'?';
      const detail=left.length===1?'“'+clean(left[0].text)+'” will stay unchecked.':
        'The remaining steps will stay unchecked.';
      ask.setAttribute('role','group');
      ask.setAttribute('aria-label',title+'. '+question+' '+detail);
      el(ask,'strong','',question);
      el(ask,'span','lw-dim',detail);
      const dismiss=()=>{
        ask.remove();action.setAttribute('aria-expanded','false');action.focus();
      };
      const keep=button(ask,'Keep open',dismiss);
      button(ask,'Complete anyway',()=>{
        if(!ask.isConnected)return;
        dismiss();
        return save();
      },'lw-accent');
      ask.addEventListener('keydown',event=>{
        if(event.key!=='Escape'||event.isComposing)return;
        event.preventDefault();event.stopPropagation();dismiss();
      });
      keep.focus();
    },'lw-icon lw-goal-symbol',goal.done?'circle-check':'flag');
    action.title=label;
    if(needsConfirmation)action.setAttribute('aria-expanded','false');
  }
  drawQuarter(parent,q,week,path,error){
    const selecting=this.tab==='next';
    const panel=el(parent,'section','lw-quarter '+(selecting?'lw-selection':'lw-vision-page'));
    const bar=el(panel,'div','lw-bar lw-board-head');
    const heading=el(bar,'div','lw-row lw-board-period');
    const move=delta=>{
      this.offset+=delta;
      this.showCompleted=false;
      return this.render();
    };
    button(heading,'Previous quarter',()=>move(-1),'lw-icon','chevron-left');
    const title=el(heading,'div');
    el(title,'small','lw-eyebrow',selecting?'Quarter goals':'Quarterly vision');
    el(title,'h2','',q.label);
    button(heading,'Next quarter',()=>move(1),'lw-icon','chevron-right');
    const tools=el(bar,'div','lw-row lw-board-tools');
    if(!selecting&&q.areas){
      const count=q.areas.reduce((n,a)=>n+a.goals.reduce((m,g)=>m+Number(g.done)+
        (g.steps||[]).filter(s=>s.done).length,0),0);
      if(count){
        const toggle=button(tools,(this.showCompleted?'Hide':'Show')+' completed ('+count+')',()=>{
          this.showCompleted=!this.showCompleted;return this.render();
        });
        toggle.setAttribute('aria-pressed',String(this.showCompleted));
      }
    }
    button(tools,'Open quarterly note',()=>this.openFile(q.path),'lw-icon','file-text');
    if(selecting)button(tools,'Edit quarter',()=>this.go('quarter'),'lw-link');
    else button(tools,'Plan next week',()=>this.go('next'),'mod-cta');
    if(error){el(panel,'p','lw-error',error.message);return;}
    const rows=week?carryModel.board(path,week,q,this.store.links,clean):new Map();
    const grid=el(panel,'div','lw-goals');
    const visible=t=>!t.done||(!selecting&&this.showCompleted);
    const modify=async(op,associate)=>{
      if(!panel.isConnected||panel.dataset.saving)return;
      panel.dataset.saving='yes';
      try{await this.edit(path,op,associate);}
      finally{
        delete panel.dataset.saving;
        if(panel.isConnected)await this.render();
      }
    };
    const pickButton=(line,row,description)=>{
      if(!row||row.blocked){
        el(line,'small','lw-dim',row?.blocked||'Unavailable');
        return;
      }
      const pick=()=>{
        if(row.copy){
          const task=row.copy;
          const boardSource=JSON.stringify(row.origin);
          if(!boardSource)throw Error('Review the weekly copy before removing it.');
          return modify({...task,kind:'unpick',path,boardSource,keepChildren:true},
            links=>carryModel.revise(links,path,task));
        }
        const {op,associate}=carryModel.pickItem(path,q,row);
        return modify(op,associate);
      };
      const label=row.copy?'Unpick':'Pick';
      button(line,label,pick,row.copy?'lw-link lw-unpick':'lw-accent lw-pick')
        .setAttribute('aria-label',label+' '+description);
    };
    const markStep=(line,name,goal,step)=>{
      const check=el(line,'input');
      check.type='checkbox';check.checked=step.done;
      check.setAttribute('aria-label',(step.done?'Reopen step ':'Complete step ')+clean(step.text));
      if(goal.done){check.disabled=true;return;}
      check.addEventListener('change',async()=>{
        check.disabled=true;
        try{
          await this.edit(q.path,{...step,name,goal,kind:'toggleStep',done:check.checked});
          if(panel.isConnected)await this.render();
        }catch(e){check.checked=step.done;report(e);}
        finally{check.disabled=false;}
      });
    };
    const icons=['briefcase','sprout','heart'];
    for(const [i,area] of q.areas.entries()){
      const name=area.name;
      const col=el(grid,'section','lw-area');
      col.setAttribute('aria-label',name);
      const head=el(col,'div','lw-row lw-axis-head');
      setIcon(el(head,'span','lw-axis-icon'),icons[i]);
      el(head,'h3','',name);
      const goals=area.goals.filter(visible);
      if(!goals.length)el(col,'p','lw-dim lw-board-empty',area.goals.length?'No open goals':'No goals yet');
      for(const goal of goals){
        const block=el(col,'article','lw-vision');
        const text=clean(goal.text),steps=(goal.steps||[]).filter(visible);
        const line=el(block,'div','lw-goal');
        if(selecting){
          const key=itemKey(q.path,{name,text:goal.text});
          const folded=this.foldedGoals.has(key);
          const collapse=button(line,text,()=>{
            if(folded)this.foldedGoals.delete(key);else this.foldedGoals.add(key);
            return this.render();
          },'lw-link lw-goal-text lw-fold');
          collapse.setAttribute('aria-expanded',String(!folded));
          collapse.setAttribute('aria-label',(folded?'Expand ':'Collapse ')+name+' · '+text);
          setIcon(el(collapse,'span'),folded?'chevron-right':'chevron-down');
          const direct=rows.get(goal.line);
          if(direct)pickButton(line,direct,'goal '+text+' · '+name);
          if(folded)continue;
        }else{
          if(goal.done)block.classList.add('lw-completed-goal');
          this.goalFlag(line,block,q,name,goal);
          const edit=button(line,text,()=>this.goalEditor(block,q,name,goal),'lw-link lw-goal-text');
          edit.setAttribute('aria-label','Edit goal '+text);
          if(goal.vision)taskLabel(el(block,'p','lw-description'),goal.vision,this.app,q.path);
        }
        for(const step of steps){
          const row=rows.get(step.line),title=clean(step.text);
          const sub=el(block,'div','lw-goal lw-step');
          if(!selecting){
            markStep(sub,name,goal,step);
            if(goal.done)el(sub,'span','lw-goal-text',title);
            else button(sub,title,()=>this.stepEditor(block,q.path,name,goal,step),'lw-link lw-goal-text')
              .setAttribute('aria-label','Edit step '+title);
            continue;
          }
          taskLabel(el(sub,'span','lw-copy'),step.text,this.app,q.path);
          pickButton(sub,row,'step '+title+' · '+name+' · '+text);
          if(row?.legacy){
            const link=button(block,'Confirm source',()=>{
              if(block.querySelector('.lw-confirm'))return;
              const ask=el(block,'div','lw-confirm lw-row');
              el(ask,'span','','Link “'+clean(row.copy.text)+'” in '+weekLabel(plus(this.base,7))+
                ' to “'+title+'” under '+name+' · '+text+'? Future weekly checks can complete this step.');
              button(ask,'Link this copy',()=>{
                const {op,associate}=carryModel.confirmSource(path,q,row);
                return modify(op,associate);
              },'lw-accent');
              button(ask,'Cancel',()=>ask.remove()).focus();
            },'lw-link lw-step-add');
            link.setAttribute('aria-label','Confirm source for '+title+' · '+name+' · '+text);
          }
        }
        if(!selecting&&!goal.done){
          button(block,'+ Add step',()=>this.stepEditor(block,q.path,name,goal),'lw-link lw-step-add')
            .setAttribute('aria-label','Add step to '+text);
        }else if(selecting&&!steps.length){
          button(block,'+ Add step',async()=>{
            await this.go('quarter');
            if(this.quarter!==q.path)return;
            const card=Array.from(this.root.querySelectorAll('.lw-vision')).find(c=>c.dataset.goalLine===String(goal.line));
            if(card)this.stepEditor(card,q.path,name,goal);
          },'lw-link lw-step-add').setAttribute('aria-label','Add step to '+text+' in Quarter');
        }
        if(!selecting){
          block.dataset.goalLine=String(goal.line);
          const all=goal.steps||[];
          if(all.length)el(block,'small','lw-dim lw-step-count',
            all.filter(s=>s.done).length+' of '+all.length+' step'+(all.length===1?'':'s'));
        }
      }
      if(!selecting)button(col,'+ Add goal',()=>this.goalEditor(col,q,name),'lw-link lw-goal-add')
        .setAttribute('aria-label','Add goal to '+name);
    }
    if(selecting)return;
    const removed=q.areas.flatMap(({name,removed})=>removed.map(goal=>({name,goal})));
    if(!removed.length)return;
    const archive=el(panel,'details','lw-removed-goals');
    el(archive,'summary','','Removed goals ('+removed.length+')');
    for(const {name,goal} of removed){
      const row=el(archive,'div','lw-bar');
      const twin=removed.some(r=>r.name===name&&r.goal!==goal&&clean(r.goal.text)===clean(goal.text));
      const label=name+' · '+clean(goal.text)+(twin?' · line '+(goal.line+1):'');
      el(row,'span','',label+(goal.done?' · Completed':''));
      const restore=button(row,'Restore',async()=>{
        if(!panel.isConnected||restore.disabled)return;
        if(this.root.querySelector('form'))throw Error('Save or cancel the open editor before restoring a goal.');
        restore.disabled=true;
        try{
          await this.edit(q.path,{...goal,kind:'restoreGoal',name,snapshot:q.raw});
          if(!panel.isConnected)return;
          if(goal.done)this.showCompleted=true;
          await this.render();
          const card=Array.from(this.root.querySelectorAll('.lw-vision')).find(c=>c.dataset.goalLine===String(goal.line));
          card?.querySelector('.lw-goal-text')?.focus();
        }finally{restore.disabled=false;}
      });
      restore.setAttribute('aria-label','Restore '+label);
    }
  }
  drawWeek(parent,model,path,date,prior){
    const next=this.tab==='next', split=next||this.showPrior;
    const plan=carryModel.plan(path,model,prior,this.store.links);
    const all=plan.sections.flatMap(s=>s.tasks);
    const canPick=plan.available.length>0;
    const head=el(parent,'div','lw-bar lw-heading');
    const summary=el(head,'div','lw-row');
    el(summary,'h2','',next?'Next week':+date===+monday(localToday())?'This week':'Weekly tasks');
    const actions=el(head,'div','lw-row lw-week-tools');
    const editor=el(parent,'div');
    button(actions,'+ Add category',()=>this.editor(editor,{
      label:'Category name',save:async name=>{
        await this.edit(path,{kind:'addGroup',name});
        return ()=>{
          const group=Array.from(this.root.querySelectorAll('.lw-group')).find(g=>g.dataset.name===name);
          if(group)this.taskEditor(group.querySelector('.lw-priorities')||group,path,name);
        };
      }
    }));
    if(next)button(actions,'+ Add task',()=>this.taskEditor(editor,path,'Other'),'lw-accent');

    let busy=false;
    const change=async(op,associate)=>{
      if(busy||!parent.isConnected)return;
      busy=true;
      try{
        await this.edit(path,op,associate);
        if(parent.isConnected)await this.render();
      }catch(e){
        if(parent.isConnected)await this.render();
        throw e;
      }finally{busy=false;}
    };
    const pick=tasks=>{
      const {op,associate}=carryModel.pick(prior.path,path,tasks);
      if(!next)this.showPrior=true;
      return change({...op,prior},associate);
    };
    const remove=(task,kind)=>change({...task,kind,path,keepChildren:true},links=>carryModel.revise(links,path,task));
    const sourceBar=()=>{
      const bar=el(parent,'div','lw-bar lw-source');
      const from=weekLabel(prior.date);
      if(next)el(bar,'span','lw-dim','Open tasks from '+from);
      else{
        const label=(split?'Hide tasks from ':'Choose from ')+from;
        const toggle=button(bar,label,()=>{this.showPrior=!this.showPrior;return this.render();},'lw-link lw-picker');
        toggle.setAttribute('aria-expanded',String(split));
      }
      if(canPick){
        const b=button(bar,'Pick all open tasks ('+plan.available.length+')',()=>pick(plan.available),'lw-accent');
        b.setAttribute('aria-label','Pick all open tasks');
      }else el(bar,'small','lw-dim','No open tasks left to pick');
    };
    if(split&&prior)sourceBar();
    const slots=new Map(),categorySlots=new Map(),names=new Map();
    for(const t of all){
      const name=clean(t.text);
      names.set(name,(names.get(name)||0)+1);
    }
    for(let day=0;day<7;day++){
      const d=isoDay(plus(date,day));
      for(const b of blockModel.list(this.store.blocks,d)){
        if(b.category){
          const key=folded(b.category);
          if(!categorySlots.has(key))categorySlots.set(key,[]);
          categorySlots.get(key).push({date:d,id:b.id,label:dayLabels[day]+' '+clock(b.start)+'–'+clock(b.end)});
          continue;
        }
        if(timeBlocks.isFocus(b)||names.get(b.name)!==1)continue;
        if(!slots.has(b.name))slots.set(b.name,[]);
        slots.get(b.name).push({date:d,id:b.id,label:dayLabels[day]+' '+clock(b.start)+'–'+clock(b.end)});
      }
    }
    const schedule=init=>this.go('blocks',this.base,{...init,tab:this.tab,base:this.base,offset:this.offset});
    const stack=el(parent,'div',split?'lw-stack lw-pairs':'lw-stack');
    const sections=plan.sections.filter(s=>split||s.index>=0);
    for(const {name,index,tasks,open} of sections){
      const group=el(stack,'section','lw-group');group.dataset.name=name;group.setAttribute('aria-label',name);
      const top=el(group,'div','lw-bar');
      const left=el(top,'div','lw-row lw-left');
      const handle=el(left,'div',split?'lw-pair-title':'lw-handle');
      if(!split)setIcon(el(handle,'span','lw-grip'),'grip-vertical');
      el(handle,'h3','',name);
      button(left,'Add task to '+name,()=>this.taskEditor(priorities,path,name),'lw-icon lw-plus','plus');
      if(index>=0){
        const add=button(left,'Schedule category '+name,()=>schedule({category:name}),'lw-icon lw-quiet','calendar-plus');
        add.title='Schedule deep work for '+name;
        for(const slot of categorySlots.get(folded(name))||[])
          button(left,slot.label,()=>schedule({block:slot}),'lw-accent lw-time lw-category-time').title=name+' · Deep work';
      }
      const arrows=el(top,'div','lw-row lw-quiet');
      if(index>=0&&folded(name)!=='other'){
        const erase=()=>change({kind:'removeGroup',name,expectedTasks:tasks,moveToOther:tasks.length>0},links=>{
          for(const task of tasks)carryModel.revise(links,path,task,{name:'Other',text:task.text});
        });
        button(arrows,'Delete category '+name,()=>{
          if(!tasks.length)return erase();
          if(group.querySelector('.lw-confirm'))return;
          const ask=el(group,'div','lw-confirm lw-row');
          el(ask,'span','','Delete '+name+' and move '+tasks.length+(tasks.length===1?' task':' tasks')+' to Other?');
          button(ask,'Move tasks to Other',erase,'lw-accent');
          button(ask,'Cancel',()=>ask.remove()).focus();
          if(top.after)top.after(ask);
        },'lw-icon lw-delete','trash-2').title='Delete category';
      }
      const move=async to=>{
        await this.edit(path,{kind:'move',name,to});
        if(!group.isConnected)return;
        await this.render();
        this.status.textContent=name+' moved to position '+(to+1)+'.';
        const row=Array.from(this.root.querySelectorAll('.lw-group')).find(g=>g.dataset.name===name);
        const choices=row?.querySelectorAll('.lw-arrow');
        if(choices?.length){const b=choices[to>index?1:0];(b.disabled?choices[to>index?0:1]:b).focus({preventScroll:true});}
      };
      // A category present only in the source has no row to reorder in the target note.
      if(!split)groupDrag(handle,index,stack,move);
      if(index>=0&&model.groups.length>1){
        for(const [delta,dir] of [[-1,'up'],[1,'down']]){
          const b=button(arrows,'Move '+name+' '+dir,()=>move(index+delta),'lw-icon lw-arrow','chevron-'+dir);
          b.disabled=index+delta<0||index+delta>=model.groups.length;
        }
      }
      const cols=el(group,'div',split?'lw-cols':'lw-single');
      const priorities=el(cols,'div','lw-priorities');
      if(split){
        priorities.setAttribute('aria-label',name+' priorities');
        if(!tasks.length)button(priorities,'+ Add priority',()=>this.taskEditor(priorities,path,name),'lw-link lw-dim');
      }
      for(const task of tasks){
        const row=el(priorities,'div','lw-task');
        if(task.level)row.setAttribute('data-level',String(task.level));
        const title=clean(task.text),times=slots.get(title)||[];
        const check=el(row,'input');check.type='checkbox';check.checked=task.done;
        check.setAttribute('aria-label','Complete '+title);
        const wording=el(row,'span','lw-wording');
        // With only links, make the blank trailing space keyboard accessible.
        // Anchors stay independent of the edit target in both cases.
        const editTarget=taskLabel(wording,task.text,this.app,path,true)||el(wording,'span','lw-blank-edit');
        const edit=()=>this.taskEditor(row,path,name,task);
        wording.addEventListener('click',e=>{
          if(!e.target.closest?.('a'))edit();
        });
        editTarget.setAttribute('role','button');editTarget.tabIndex=0;
        editTarget.setAttribute('aria-label','Edit '+title);
        if(editTarget.textContent)editTarget.title='Edit task';
        editTarget.addEventListener('keydown',e=>{
          if(e.key==='Enter'||e.key===' '){
            e.preventDefault();e.stopPropagation();edit();
          }
        });
        const meta=el(row,'div','lw-row lw-meta');
        for(const slot of times)button(meta,slot.label,()=>schedule({block:slot}),'lw-accent lw-time');
        const add=button(meta,'Schedule '+title,()=>schedule({task:{name,text:title}}),'lw-icon','calendar-plus');
        add.hidden=task.done||times.length>0;
        if(split&&plan.owned.has(task.pickId)){
          const unpick=button(meta,'Unpick',()=>remove(task,'unpick'),'lw-link lw-unpick');
          unpick.setAttribute('aria-label','Unpick '+title);
        }else{
          const del=button(meta,'Delete '+title,()=>remove(task,'removeTask'),'lw-icon lw-quiet lw-delete','trash-2');
          del.title='Delete task';
        }
        check.addEventListener('change',async()=>{
          check.disabled=true;
          try{
            await this.edit(path,{...task,kind:'toggle',done:check.checked});
            task.done=check.checked;add.hidden=task.done||times.length>0;
            if(next&&task.pickId&&parent.isConnected)await this.render();

          }catch(e){check.checked=task.done;report(e);}
          finally{check.disabled=false;}
        });
      }
      if(!split)continue;
      const right=el(cols,'div','lw-open');right.setAttribute('aria-label',name+' open tasks');
      const header=el(right,'div','lw-bar lw-column-heading');
      el(header,'span','','Open tasks');
      if(open.length){
        const b=button(header,'Pick all ('+open.length+')',()=>pick(open),'lw-link lw-group-pick');
        b.setAttribute('aria-label','Pick all in '+name);
      }else el(right,'div','lw-empty lw-dim','None left');
      for(const t of open){
        const line=el(right,'div','lw-bar lw-choice'),col=el(line,'span','lw-copy');
        if(t.level)col.setAttribute('data-level',String(t.level));
        taskLabel(col,t.text,this.app,prior.path);
        button(line,'Pick',()=>pick([t]),'lw-accent lw-pick').setAttribute('aria-label','Pick '+clean(t.text));
      }
    }
    if(!split&&prior&&(canPick||plan.owned.size))sourceBar();
  }
  drawFocus(parent,model,src){
    const box=el(parent,'div','lw-focus');el(box,'h3','','Focus');
    const grid=el(box,'div','lw-grid');
    for(const label of ['Count',...dayLabels,'Total'])el(grid,'span','lw-th',label);
    for(let r=0;r<2;r++){
      const label=r?'Study':'Work';
      el(grid,'strong','',label);
      const nums=model.counts.slice(7*r,7*r+7);
      const update=()=>{const values=nums.filter(v=>v!==null);total.textContent=values.length?String(values.reduce((a,b)=>a+b,0)):'–';};
      dayLabels.forEach((d,c)=>{
        const cell=el(grid,'input');cell.type='number';cell.inputMode='numeric';cell.min='0';cell.step='1';
        cell.value=nums[c]??'';cell.placeholder='·';cell.setAttribute('aria-label',d+' '+label+' count');
        cell.addEventListener('keydown',e=>{if(e.key==='Enter')cell.blur();});
        cell.addEventListener('change',async()=>{
          const value=cell.value===''?null:cell.valueAsNumber;
          if(!cell.validity.valid||(value!==null&&!Number.isSafeInteger(value))){cell.value=nums[c]??'';report('Enter a whole number or leave the cell empty.');return;}
          try{
            await this.edit(src,{kind:'count',row:r,col:c,value});
            nums[c]=value;update();

          }
          catch(e){cell.value=nums[c]??'';report(e);}
        });
      });
      const total=el(grid,'output');total.setAttribute('aria-label',label+' total');update();
    }
  }
}
module.exports=class Planner extends Plugin{
  async onload(){
    const state=await this.loadData();
    if(state?.live?.plannerSchema!=null&&state.live.plannerSchema!==1){
      new Notice('Chosen Hours · Unsupported data format. Use a compatible version. Nothing was changed.',8000);
      return;
    }
    this.state={...state,live:state?.live||{}};
    this.registerView(TYPE,leaf=>new PlannerView(leaf,this));
    this.addRibbonIcon('calendar-range','Open this week',()=>this.showPlanner().catch(report));
    this.addCommand({id:'all-weeks',name:'Browse all weeks',callback:()=>this.showPlanner(null,true).catch(report)});
    this.addCommand({id:'open',name:'Open this week',callback:()=>this.showPlanner().catch(report)});
    this.registerMarkdownCodeBlockProcessor('chosen-hours',(source,container)=>{
      const date=source.trim();
      const start=/^\d{4}-\d\d-\d\d$/.test(date)?new Date(date+'T00:00:00Z'):null;
      const week=start&&Number.isFinite(+start)&&isoDay(start)===date?monday(start):null;
      const label=week?'Open '+weekLabel(week):date==='all'?'All weeks':'Open this week';
      button(el(container,'div','lw-launch'),label,()=>this.showPlanner(week,date==='all'),'mod-cta');
    });
  }
  async showPlanner(week=null,browse=false){
    const ws=this.app.workspace;
    let leaf=ws.getLeavesOfType(TYPE)[0];
    if(!leaf){
      leaf=ws.getLeaf('tab');
      await leaf.setViewState({type:TYPE,active:true});
    }
    await ws.revealLeaf(leaf);
    if(leaf.view instanceof PlannerView){
      await leaf.view.go('week',week||monday(localToday()));
      if(browse)leaf.view.setLibrary(true);
    }
  }
};
