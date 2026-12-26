'use strict';

const fold = s => s.trim().toLowerCase();
const itemKey = (path,t) => JSON.stringify([path,fold(t.name),fold(t.text)]);
const record = id => 'pick:'+id;
const pointer = id => 'step:'+id;
// Keep the existing metadata key for carryovers. A direct goal has its own
// marker type and an empty step slot, which can never be a parsed step.
const stamp = (path,id,isGoal=false) => (isGoal?'goal-v1:':'v1:')+path+':'+id;
function sourceRef(links={},task){
  if(!task?.pickId)return;
  const raw=links[pointer(task.pickId)];
  const m=typeof raw==='string'&&/^(?:goal-)?v1:(Quarters\/\d{4}-Q[1-4]\.md):([a-f0-9]{32})$/.exec(raw);
  const context=vision(links,task);
  if(!m||m[1]!==context?.[0])return;
  const isGoal=raw.startsWith('goal-');
  if(isGoal!==(context[3]===''))return;
  const [from]=task.pickId.split(':');
  if(from.includes('-Q')&&m[1]!=='Quarters/'+from+'.md')return;
  return {path:m[1],id:m[2],key:raw,isGoal};
}
const contextKey=(links,t)=>sourceRef(links,t)?.key||
  (vision(links,t)?JSON.stringify(vision(links,t).map(fold)):undefined);
const code = path => {
  const m = /^Weeks\/(\d{4}-W\d{2})\.md$/.exec(path);
  if(!m)throw Error('Expected a weekly note.');
  return m[1];
};

// An unmarked task can block a duplicate. It can NEVER authorize Unpick.
// Provenance for a new copy follows the copy, including after a rename.
function plan(path,week,prior,links={}){
  const target=code(path);
  const sections=week.groups.map(({name,tasks},index)=>({
    name,index,tasks:tasks.map(t=>({...t,name})),open:[]
  }));
  const tasks=sections.flatMap(s=>s.tasks);
  const taken=new Set(tasks.map(t=>itemKey(path,t)));
  const origins=new Set(), ids=new Map();
  const contexts=new Set(tasks.map(t=>contextKey(links,t)).filter(Boolean));
  for(const t of tasks)if(t.pickId){
    ids.set(t.pickId,(ids.get(t.pickId)||0)+1);
    if(links[record(t.pickId)])origins.add(links[record(t.pickId)]);
  }
  const owned=new Set();
  for(const [id,count] of ids){
    const [from,to]=id.split(':');
    if(count===1&&(from.includes("-Q")||from<to)&&to===target)owned.add(id);
  }
  const available=[];
  if(prior){
    if(code(prior.path)>=target)throw Error('Only pick from an earlier week.');
    const seen=new Set(),reserved=new Set(prior.tasks.map(t=>itemKey(path,t)));
    for(let t of prior.tasks){
      if(t.done)continue;
      const origin=itemKey(prior.path,t);
      const context=vision(links,t);
      if(context&&contexts.has(contextKey(links,t)))continue;
      if(t.text.includes('%%lw-pick:'))continue;
      if(t.pickId&&(t.pickId.split(':')[1]!==code(prior.path)||
        (prior.raw&&prior.raw.split('%%lw-pick:'+t.pickId+'%%').length!==2)||
        prior.tasks.filter(row=>row.pickId===t.pickId).length!==1))continue;
      if(seen.has(origin))continue;
      seen.add(origin);
      // Old 0.3.0 mappings only identify text. Respect them for duplicate
      // suppression but never remove the inferred destination.
      const legacy=links['copy:'+path+':'+origin];
      if(taken.has(legacy)||origins.has(origin))continue;
      if(taken.has(itemKey(path,t))){
        // A different quarterly source was picked first. Preserve both
        // identities without ever relabeling an unmarked manual task.
        const hits=tasks.filter(r=>itemKey(path,r)===itemKey(path,t));
        if(!context||hits.some(r=>!vision(links,r)))continue;
        const suffix=context[1]+' · '+context[0].split('/').pop().replace(/\.md$/,'');
        t={...t,sourceText:t.text,text:t.text+' ('+suffix+')'};
        if(taken.has(itemKey(path,t))||reserved.has(itemKey(path,t)))continue;
        reserved.add(itemKey(path,t));
      }
      let section=sections.find(s=>fold(s.name)===fold(t.name));
      if(!section){
        section={name:t.name,index:-1,tasks:[],open:[]};
        const i=sections.findIndex(s=>fold(s.name)==='other');
        sections.splice(i<0?sections.length:i,0,section);
      }
      section.open.push(t);
      available.push(t);
    }
  }
  return {sections,owned,available};
}

function randomId(){
  if(globalThis.crypto?.randomUUID)return globalThis.crypto.randomUUID().replace(/-/g,'');
  const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}

function pick(from,path,tasks,makeId=randomId){
  const src=code(from),dest=code(path);
  if(src>=dest)throw Error('Only pick from an earlier week.');
  const seen=new Set(),rows=[],parents=new Map();
  for(const t of tasks){
    const key=itemKey(from,t);
    if(t.done||seen.has(key))continue;
    seen.add(key);parents.set(key,t);
    // Never forward a previous week's identifier.
    rows.push({name:t.name,text:t.text,pickId:src+':'+dest+':'+makeId()});
  }
  return {
    op:{kind:'pickMany',tasks:rows},
    associate(links){
      for(const t of rows){
        const parent=parents.get(itemKey(from,t));
        const origin=itemKey(from,{name:parent.name,text:parent.sourceText??parent.text});
        links[record(t.pickId)]=origin;
        const context=vision(links,parent);
        if(context)links['vision:'+t.pickId]=JSON.stringify(context);
        const ref=sourceRef(links,parent);
        if(ref)links[pointer(t.pickId)]=ref.key;
        if(links[origin])links[itemKey(path,t)]=links[origin];
      }
    }
  };
}

// Keep goal links and downstream copy records when editing a task in place.
function revise(links,path,task,next){
  const old=itemKey(path,task),replacement=next&&itemKey(path,next),goal=links[old];
  delete links[old];
  if(goal&&replacement)links[replacement]=goal;
  if(!next&&task.pickId){
    delete links[record(task.pickId)];
    delete links['vision:'+task.pickId];
    delete links[pointer(task.pickId)];
  }
  for(const [k,v] of Object.entries(links)){
    if(v!==old)continue;
    if(k.startsWith('copy:')){
      if(replacement)links[k]=replacement;else delete links[k];
    }else if(k.startsWith('pick:')&&replacement)links[k]=replacement;
  }
}



// The source remains ordinary quarterly Markdown. Preserve the display case
// and axis on the picked copy, even when the following week carries it again.
function vision(links={},task){
  if(!task?.pickId)return;
  const value=links['vision:'+task.pickId];
  if(!value)return;
  try{
    const data=JSON.parse(value);
    if(Array.isArray(data)&&data.length===4&&data.every(v=>typeof v==='string'))return data;
  }catch{}
}
// A standalone goal belongs under its area. A step belongs under its goal.
// Keep a marked parent available for Unpick if steps were added later.
function* items(goal){
  if(!goal.steps?.length||goal.goalId)yield goal;
  yield* goal.steps||[];
}
function board(path,week,q,links={},label=s=>s){
  const {sections,owned}=plan(path,week,null,links);
  const tasks=sections.flatMap(s=>s.tasks),bySource=new Map(),result=new Map();
  for(const task of tasks){
    const v=vision(links,task);
    if(!v)continue;
    const key=contextKey(links,task);
    if(!bySource.has(key))bySource.set(key,[]);
    bySource.get(key).push(task);
  }
  const occurrences=new Map(),titles=new Map();
  // A removed goal still owns its IDs and may disambiguate older, title-only picks.
  for(const area of q.areas)for(const g of [...area.goals,...(area.removed||[])])for(const s of items(g)){
    const sourceId=s===g?g.goalId:s.stepId;
    if(sourceId){
      const key=stamp(q.path,sourceId,s===g);
      occurrences.set(key,(occurrences.get(key)||0)+1);
    }
    const labelKey=JSON.stringify([q.path,area.name,g.text,s===g?'':s.text].map(fold));
    titles.set(labelKey,(titles.get(labelKey)||0)+1);
  }
  for(const {name:axis,goals} of q.areas)for(const goal of goals){
    if(goal.done)continue;
    for(const item of items(goal)){
      if(item.done)continue;
      const isGoal=item===goal,sourceId=isGoal?goal.goalId:item.stepId;
      const title=isGoal?axis:label(goal.text).trim();
      const name=week.groups.find(g=>fold(g.name)===fold(title))?.name??title;
      const source=[q.path,axis,goal.text,isGoal?'':item.text],legacy=JSON.stringify(source.map(fold));
      const id=sourceId?stamp(q.path,sourceId,isGoal):legacy+'@'+item.line;
      const row={id,name,source,text:item.text,line:item.line,goalLine:goal.line,isGoal,sourceId};
      const direct=bySource.get(id)||[],older=bySource.get(legacy)||[];
      if(isGoal&&goal.steps?.length&&!direct.length)continue;
      result.set(item.line,row);
      if(sourceId&&occurrences.get(id)!==1||/%%lw-(?:goal|step|pick):/.test(item.text)){
        row.blocked='Check markers';continue;
      }
      const matches=direct.length?direct:older;
      if(matches.length){
        if(!direct.length&&(isGoal||titles.get(legacy)!==1||links[pointer(matches[0].pickId)]!==undefined)){
          row.blocked='Check copies';continue;
        }
        if(matches.length===1&&owned.has(matches[0].pickId)){
          row.copy=matches[0];row.origin=vision(links,row.copy);
          row.legacy=!direct.length;
        }
        else row.blocked='Check copies';
        continue;
      }
      if(!name||fold(name)==='focus'||name.includes('%%lw-pick:')){
        row.blocked='Rename goal';continue;
      }
      const same=()=>tasks.filter(t=>itemKey(path,t)===itemKey(path,row));
      // A manual match never becomes a removable pick. If different origins
      // share both a goal and a step title, disambiguate only the new copy.
      const hits=same();
      if(hits.some(t=>!vision(links,t)))row.blocked='On list';
      else if(hits.length){
        row.text=item.text+' ('+axis+' · '+q.id+')';
        if(same().length){
          let n=2;
          do{row.text=item.text+' ('+axis+' · '+q.id+' · '+n+')';n++;}while(same().length);
        }
      }
    }
  }
  return result;
}
function steps(path,week,q,links={},label){
  return [...board(path,week,q,links,label).values()].filter(t=>!t.isGoal&&!t.blocked&&!t.copy);
}
function pickItem(path,q,candidate){
  if(!/^Quarters\/\d{4}-Q[1-4]\.md$/.test(q.path))throw Error('Choose a quarterly note.');
  if(candidate.copy||candidate.blocked)throw Error('That item is already on the list or unavailable.');
  const {name,text,source,isGoal}=candidate;
  const pickId=q.path.slice(9,-3)+':'+code(path)+':'+randomId();
  const sourceId=candidate.sourceId||randomId();
  return {
    op:{kind:isGoal?'pickGoal':'pickStep',quarter:q,candidate,sourceId,task:{name,text,pickId}},
    associate(links){
      links[record(pickId)]=JSON.stringify(source);
      links['vision:'+pickId]=JSON.stringify(source);
      links[pointer(pickId)]=stamp(q.path,sourceId,isGoal);
      links[itemKey(path,{name,text})]=itemKey(q.path,{name:source[1],text:source[2]});
    }
  };
}
function confirmSource(path,q,candidate){
  if(candidate.isGoal||!candidate.legacy||!candidate.copy||candidate.copy.pickId.split(':')[1]!==code(path))
    throw Error('Review the older pick again.');
  const sourceId=candidate.sourceId||randomId(),pickId=candidate.copy.pickId;
  return {
    op:{kind:'confirmSource',quarter:q,candidate,sourceId},
    associate(links){
      if(links[pointer(pickId)]!==undefined)throw Error('The link changed.');
      links[pointer(pickId)]=stamp(q.path,sourceId);
    }
  };
}
function reviseVision(links,path,name,goal,step,value){
  const prior=itemKey(path,{name,text:goal.text});
  for(const [key,old] of Object.entries(links)){
    if(!step&&!goal.sharedTitle&&old===prior){
      if(value)links[key]=itemKey(path,{name,text:value});
      else delete links[key];
    }
    if(!key.startsWith('vision:'))continue;
    const id=key.slice(7),source=vision(links,{pickId:id});
    const ref=sourceRef(links,{pickId:id});
    if(goal.sharedTitle&&!ref)continue;
    if(ref?.isGoal){
      if(step||ref.path!==path||ref.id!==goal.goalId)continue;
    }else if(ref&&(ref.path!==path||(step?step.stepId!==ref.id:!goal.steps?.some(s=>s.stepId===ref.id))))continue;
    if(!source||source[0]!==path||source[1]!==name||source[2]!==goal.text||
       (step&&source[3]!==step.text))continue;
    // Deleting a source step need not erase the copy or its history.
    if(!value)continue;
    source[step?3:2]=value;
    links[key]=JSON.stringify(source);
    if(links[record(id)]===old)links[record(id)]=links[key];
  }
}

module.exports={plan,pick,revise,itemKey,board,steps,pickItem,vision,reviseVision,sourceRef,confirmSource};
