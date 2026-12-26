'use strict';

// Times belong to the local wall clock. Dates are plain calendar days, so a
// daylight-saving transition never changes a saved block or a week boundary.
const add=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
const stamp=(d,weekday=true)=>new Date(d+'T00:00:00Z').toLocaleDateString('en-US',
  {weekday:weekday?'short':undefined,month:'short',day:'numeric',timeZone:'UTC'});
const time=n=>[Math.floor(n/60),n%60].map(i=>String(i).padStart(2,'0')).join(':');
const minutes=s=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):NaN;
const endMinutes=s=>s==='00:00'?1440:minutes(s);
// IDs are stored in calendar entries and recurrence rules. Add types with
// fresh IDs. Move retired IDs to legacyTypes so old blocks remain editable.
const activeTypes=new Map([[0,'Deep work'],[3,'Break'],[7,'Deep rest'],[8,'General']]);
const legacyTypes=new Map([[1,'Admin'],[2,'Meeting'],[4,'Shutdown'],[5,'Personal'],[6,'Study']]);
const typeLabel=id=>activeTypes.get(id)??legacyTypes.get(id)??('Type '+id);
const focusName='Focus';
const isFocus=b=>!b.category&&b.type===0&&(b.name===focusName||b.name==='Focus block');
const categoryValue=name=>'category:'+name;
const categoryOf=value=>value?.startsWith('category:')?value.slice('category:'.length):undefined;
function freeTime(items,hours){
  // Prefer a visible slot. A full display window needn't mean a full day.
  for(const {start,end} of [hours,{start:0,end:1440}]){
    let cursor=start;
    for(const b of items){
      if(b.start>=end)break;
      if(cursor+15<=b.start)return [cursor,Math.min(b.start,cursor+60)];
      cursor=Math.max(cursor,b.end);
    }
    if(cursor<end)return [cursor,Math.min(end,cursor+60)];
  }
  throw Error('This day is full. Choose a different day.');
}
module.exports=function blocks(host,ctx){
  const {model,grid}=ctx;
  const dates=Array.from({length:7},(_,i)=>add(ctx.monday,i));
  const fallback={rules:[],dates:{}};
  const state=()=>ctx.data.blocks??fallback;
  const key=(d,b)=>JSON.stringify([d,b.id]);
  const el=(parent,tag,cls='',text)=>{
    const node=host.ownerDocument.createElement(tag);
    node.className=cls;
    if(text!==undefined)node.textContent=text;
    parent.appendChild(node);
    return node;
  };
  const ui=el(host,'div','lw-blocks');
  let date=dates.includes(ctx.today)?ctx.today:dates[0],view='week';
  let busy=false,edit=null,bulk=null,undo=null,error;
  let allHours=false,hoursOpen=false;
  const preferred=()=>grid.displayHours(ctx.data.displayHours);
  const button=(parent,title,run,cls='lwb-link')=>{
    const node=el(parent,'button',cls,title);node.type='button';
    node.addEventListener('click',e=>{e.preventDefault();if(!busy)run();});
    return node;
  };
  function showError(e){
    error.textContent=e.message||String(e);
    error.scrollIntoView?.({block:'nearest'});
  }
  async function closeEditor(){
    const back=edit?.back;
    edit=null;bulk=null;
    if(back&&ctx.onReturn){
      try{await ctx.onReturn();}
      catch(e){render();showError(e);}
    }else render();
  }
  async function commit(ops){
    if(busy)return;
    busy=true;
    try{
      const previous=state(),next=ops===null?undo:model.apply(previous,ops);
      await ctx.save(next,previous);
      ctx.data.blocks=next;
      undo=ctx.managedUndo||ops===null?null:previous;
      await closeEditor();
    }catch(e){showError(e);}
    finally{busy=false;}
  }
  function open(d,start,end,block,task,back=false,category){
    if(busy||bulk)return;
    hoursOpen=false;
    // A second click on an empty slot can reposition the proposed task.
    const draft=!block&&!edit?.block?edit?.draft?.():null;
    date=d;edit={start,end,block,task,category,draft,back:back||!!(draft&&edit.back)};render();
  }
  function addBlock(task,category){
    const fromWeek=!!(task||category);
    const candidates=fromWeek?dates.filter(d=>d>=date):[date];
    for(const day of candidates){
      const items=model.list(state(),day);
      let slot;
      try{slot=freeTime(items,allHours?grid.fullDay:preferred());}catch{continue;}
      return open(day,...slot,null,task,fromWeek,category);
    }
    if(!error)render();
    showError(Error(fromWeek?'No free time left this week.':'This day is full. Choose a different day.'));
  }
  function select(d,b){
    if(busy)return;
    if(!bulk)return open(d,b.start,b.end,b);
    const id=key(d,b);
    if(bulk.has(id))bulk.delete(id);else bulk.add(id);
    render();
  }
  function editor(){
    const b=edit.block;
    const form=el(ui,'form','lwb-form');
    const field=(parent,label,tag='select')=>{
      const group=el(parent,'label','lwb-field');
      el(group,'span','',label);const input=el(group,tag);
      input.setAttribute('aria-label',label);return input;
    };
    const option=(parent,text,value)=>{el(parent,'option','',text).value=String(value);};
    const top=el(form,'div','lwb-name-row');
    const name=field(top,'Block name','input');
    const draft=edit.draft;
    name.type='text';name.placeholder='What will you do?';
    name.value=draft?.name??b?.name??edit.task?.text??edit.category??focusName;
    const task=field(top,'From this week');
    option(task,focusName,'focus');
    option(task,'Custom block','custom');
    // Keep an older category selectable on a week where it no longer exists.
    // Never infer category membership by comparing the block title to a task.
    const category=categoryOf(draft?.choice)??b?.category??edit.category;
    const categories=new Set(ctx.categories||[]);
    if(category)categories.add(category);
    for(const value of categories)option(task,'Category · '+value,categoryValue(value));
    ctx.tasks.forEach((t,i)=>option(task,t.name+' · '+t.text,i));
    const index=ctx.tasks.findIndex(t=>t.text===name.value&&(!edit.task||t.name===edit.task.name));
    const useFocus=!edit.task&&(!b||isFocus(b));
    task.value=draft?.choice??(category?categoryValue(category):useFocus?'focus':index>=0?String(index):'custom');
    let custom=draft?.custom??(task.value==='custom'?name.value:'');
    const row=el(form,'div','lwb-times');
    const when=field(row,'Day');
    for(const d of dates)option(when,stamp(d),d);
    when.value=date;
    const start=field(row,'Start','input'),end=field(row,'End','input');
    start.type=end.type='time';start.value=time(edit.start);end.value=time(edit.end%1440);
    end.title='00:00 ends at midnight';
    const type=field(row,'Type');
    const selectedType=Number(draft?.type??b?.type??0);
    for(const [id,label] of activeTypes)option(type,label,id);
    // A select without a matching option silently yields an empty value,
    // which Number('') converts to zero. Keep the existing ID selectable.
    if(!activeTypes.has(selectedType))option(type,typeLabel(selectedType),selectedType);
    type.value=String(selectedType);
    name.addEventListener('input',()=>{
      if(categoryOf(task.value))return;
      task.value='custom';custom=name.value;
    });
    task.addEventListener('change',()=>{
      if(task.value==='focus'){name.value=focusName;type.value='0';}
      else if(categoryOf(task.value)){name.value=categoryOf(task.value);type.value='0';}
      else if(task.value==='custom'){name.value=custom;name.focus();name.select?.();}
      else name.value=ctx.tasks[Number(task.value)].text;
    });
    const base=b&&model.defaults(state(),date).some(r=>r.id===model.keyOf(b));
    const future=b&&model.defaults(state(),add(date,7)).some(r=>r.id===model.keyOf(b));
    const actions=el(form,'div','lwb-actions');
    const save=el(actions,'button','mod-cta',b?'Save changes':'Save block');save.type='submit';
    button(actions,'Cancel',closeEditor);
    const repeatLabel=el(actions,'label','lwb-repeat'),repeat=el(repeatLabel,'input');
    repeat.type='checkbox';repeat.checked=!!draft?.repeat;
    edit.draft=()=>({name:name.value,choice:task.value,custom,type:type.value,repeat:repeat.checked});
    const desc=el(repeatLabel,'span','',future?'Also update future weeks':'Repeat weekly');
    when.addEventListener('change',()=>{
      desc.textContent=when.value===date&&future?'Also update future weeks':'Repeat weekly';
    });
    if(b){
      if(future)button(actions,'Stop from next week',()=>commit([{kind:'stop',date,id:b.id}]));
      if(base&&b.source!=null)button(actions,'Restore default',()=>commit([{kind:'restore',date,id:b.id}]));
      button(actions,base?'Skip this date':'Delete block',()=>commit([{kind:'remove',date,id:b.id}]),'lwb-link lwb-remove');
    }
    const submit=e=>{
      e.preventDefault();
      if(busy)return;
      if(type.value==='')return showError(Error('Choose a block type.'));
      const value={name:name.value,start:minutes(start.value),end:endMinutes(end.value),type:Number(type.value)};
      if(categoryOf(task.value))value.category=categoryOf(task.value);
      const move=!!b&&date!==when.value;
      const ops=move?[{kind:'remove',date,id:b.id}]:[];
      if(move&&future&&repeat.checked)ops.push({kind:'stop',date,id:b.id});
      ops.push({kind:'put',date:when.value,id:move?undefined:b?.id,value,repeat:!!repeat.checked});
      const old=date;date=when.value;
      commit(ops).then(()=>{if(edit)date=old;});
    };
    form.addEventListener('submit',submit);
    form.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&!busy){e.preventDefault();e.stopPropagation();closeEditor();}
    });
    return ()=>{
      name.focus({preventScroll:true});
      if(!b&&!draft)name.select?.();
      form.scrollIntoView?.({block:'nearest'});
    };
  }
  function dayList(){
    const strip=el(ui,'div','lwb-strip');
    for(const d of dates){
      const day=button(strip,stamp(d).split(',')[0],()=>{date=d;edit=null;render();},'lwb-day');
      el(day,'strong','',String(Number(d.slice(-2))));
      day.setAttribute('aria-label',stamp(d));day.setAttribute('aria-pressed',String(d===date));
    }
    const list=model.list(state(),date);
    if(!list.length)el(ui,'div','lwb-muted lwb-empty','No blocks planned');
    for(const b of list){
      const row=button(ui,'',()=>select(date,b),'lwb-row lwb-color-'+b.type);
      row.setAttribute('aria-label','Edit '+time(b.start)+' '+b.name);
      const detail=(b.category?'Category · '+(b.category!==b.name?b.category+' · ':''):'')+typeLabel(b.type);
      row.setAttribute('aria-description',detail);
      el(row,'span','lwb-clock',time(b.start)+'–'+time(b.end));
      const main=el(row,'span','lwb-main');
      el(main,'span','',b.name);el(main,'span','lwb-muted',detail);
      el(row,'span','lwb-length',(b.end-b.start)+'m');
    }
  }
  function hoursEditor(previous){
    const form=el(ui,'form','lwb-form lwb-hours-form');
    form.setAttribute('aria-label','Displayed hours');
    const field=label=>{
      const group=el(form,'label','lwb-field');
      el(group,'span','',label);
      const input=el(group,'input');
      input.type='time';input.required=true;input.setAttribute('aria-label',label);
      input.addEventListener('input',()=>{error.textContent='';});
      return input;
    };
    const from=field('Display start'),until=field('Display end');
    until.title='00:00 means midnight at the end of the day';
    const fill=range=>{
      from.value=time(range.start);until.value=time(range.end%1440);
      if(error)error.textContent='';
    };
    fill(allHours?grid.fullDay:previous);
    const presets=el(form,'div','lwb-actions');
    button(presets,'All 24 hours',()=>fill(grid.fullDay));
    button(presets,'Reset',()=>fill(grid.displayHours()));
    const actions=el(form,'div','lwb-actions lwb-hours-save');
    const close=()=>{
      hoursOpen=false;render();
      ui.querySelector('.lwb-hours-toggle')?.focus({preventScroll:true});
    };
    button(actions,'Cancel',close);
    const apply=el(actions,'button','mod-cta','Apply');apply.type='submit';
    form.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&!busy){e.preventDefault();e.stopPropagation();close();}
    });
    form.addEventListener('submit',async e=>{
      e.preventDefault();
      if(busy)return;
      const next={start:minutes(from.value),end:endMinutes(until.value)};
      if(!grid.validHours(next)){
        showError(Error('Choose an end after the start. Use 00:00 for midnight.'));
        until.focus();return;
      }
      busy=true;apply.disabled=true;
      try{
        if(next.start!==previous.start||next.end!==previous.end)
          await ctx.saveHours(next,previous);
        allHours=false;close();
      }catch(e){showError(e);apply.disabled=false;}
      finally{busy=false;}
    });
    return ()=>from.focus({preventScroll:true});
  }
  function render(){
    const oldGrid=ui.querySelector('.lwg-root');
    const scrollTop=oldGrid?.scrollTop,scrollLeft=oldGrid?.scrollLeft;
    ui.replaceChildren();
    const data=state(),days=dates.map(d=>model.list(data,d));
    const pairs=dates.flatMap((d,i)=>days[i].map(b=>[d,b]));
    const range=preferred();
    const outside=pairs.filter(([,b])=>b.start<range.start||b.end>range.end).length;
    // Bulk actions must never select invisible blocks. Day is an unfiltered agenda.
    const hours=(allHours||(bulk&&outside>0))?grid.fullDay:range;
    const repeats=(d,b)=>model.repeats(data,d,b);
    const chosen=(d,b)=>bulk?.has(key(d,b))||false;
    const bar=el(ui,'div','lwb-bar');
    if(bulk){
      const ops=pairs.filter(([d,b])=>chosen(d,b)!==repeats(d,b)).map(([date,b])=>({
        kind:chosen(date,b)?'repeat':'stop',date,id:b.id
      }));
      el(bar,'strong','',bulk.size+' repeating weekly');
      const tools=el(bar,'div','lwb-actions');
      button(tools,'Select all',()=>{bulk=new Set(pairs.map(p=>key(...p)));render();});
      button(tools,'Cancel',()=>{bulk=null;render();});
      const apply=button(tools,'Apply from '+stamp(add(ctx.monday,7),false),()=>commit(ops),'mod-cta');
      apply.disabled=!ops.length;
      const stops=ops.filter(o=>o.kind==='stop').length;
      if(stops)el(ui,'span','lwb-muted',stops+(stops===1?' block will stop repeating.':' blocks will stop repeating.'));
    }else{
      const controls=el(bar,'div','lwb-actions');
      const switcher=el(controls,'div','lwb-switch');
      for(const v of ['week','day']){
        const toggle=button(switcher,v==='week'?'Week':'Day',()=>{view=v;edit=null;hoursOpen=false;render();},'lw-nav');
        toggle.setAttribute('aria-pressed',String(view===v));
      }
      if(view==='week'&&!edit){
        const label=time(hours.start)+'–'+time(hours.end);
        const toggle=button(controls,label,()=>{
          hoursOpen=!hoursOpen;render();
          if(!hoursOpen)ui.querySelector('.lwb-hours-toggle')?.focus({preventScroll:true});
        },'lwb-link lwb-hours-toggle');
        toggle.setAttribute('aria-label','Displayed hours · '+label);
        toggle.setAttribute('aria-expanded',String(hoursOpen));
        toggle.title='Change displayed hours';
        ctx.setIcon(el(toggle,'span'),hoursOpen?'chevron-up':'chevron-down');
        if(!hoursOpen&&(range.start!==0||range.end!==1440)){
          const full=button(controls,allHours?'Back to saved hours':outside?outside+' outside · Show 24 h':'Show 24 h',()=>{
            allHours=!allHours;render();
            ui.querySelector('.lwb-full-day')?.focus({preventScroll:true});
          },'lwb-link lwb-full-day');
          full.title=allHours?'Return to '+time(range.start)+'–'+time(range.end):
            (outside?outside+' block'+(outside===1?' extends':'s extend')+' outside the displayed hours. ':'')+
            'Show all 24 hours for this view only';
        }
      }
      const tools=el(bar,'div','lwb-actions');
      if(!edit&&!hoursOpen){
        if(undo)button(tools,'Undo',()=>commit(null));
        if(view==='week'&&pairs.length)button(tools,'Set defaults',()=>{
          bulk=new Set(pairs.filter(p=>repeats(...p)).map(p=>key(...p)));render();
        });
        button(tools,'+ Add block',addBlock,'mod-cta');
      }
    }
    const focus=edit?editor():hoursOpen?hoursEditor(range):null;
    error=el(ui,'div','lwb-error');error.setAttribute('role','alert');
    if(view==='week'){
      const root=grid(ui,{
        dates,today:ctx.today,days,hours,repeats,chosen,bulk:!!bulk,setIcon:ctx.setIcon,typeLabel,
        selected:(d,b)=>date===d&&edit?.block?.id===b.id,
        onAdd:open,onSelect:select,onDay:d=>{if(!busy){view='day';date=d;edit=null;hoursOpen=false;render();}}
      });
      root.dataset.hours=hours.start+'-'+hours.end;
      if(oldGrid){
        root.scrollLeft=scrollLeft;
        if(oldGrid.dataset.hours===root.dataset.hours)root.scrollTop=scrollTop;
      }
    }else dayList();
    if(!bulk&&!edit&&!hoursOpen){
      const hidden=(view==='week'?dates:[date]).flatMap(d=>model.defaults(data,d)
        .filter(r=>!model.list(data,d).some(b=>model.keyOf(b)===r.id)).map(r=>[d,r]));
      if(hidden.length){
        const footer=el(ui,'div','lwb-actions lwb-footer');
        el(footer,'span','lwb-muted','Skipped');
        for(const [date,b] of hidden)button(footer,'Restore '+stamp(date)+' · '+b.name,()=>commit([{kind:'restore',date,id:b.id}]));
      }
    }
    if(focus)focus();
  }
  if(ctx.initialBlock){
    const {date:d,id}=ctx.initialBlock;
    const block=dates.includes(d)&&model.list(state(),d).find(b=>b.id===id);
    if(block)return open(d,block.start,block.end,block,null,true);
    render();showError(Error('That block is no longer scheduled.'));
  }else if(ctx.initialCategory)addBlock(null,ctx.initialCategory);
  else if(ctx.initialTask)addBlock(ctx.initialTask);
  else render();
};
module.exports.isFocus=isFocus;
