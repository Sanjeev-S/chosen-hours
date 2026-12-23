'use strict';

// A legacy rule applies indefinitely on its weekdays. A promoted block starts
// with "from". Each change takes effect on one weekday, leaving all earlier
// weeks and the other weekdays on a shared rule intact.
const keyOf = b => b.source ?? b.id;
const byTime = (a,b) => a.start-b.start || a.end-b.end;
const fields = ['name','start','end','type','category'];
const same = (a,b) => fields.every(k=>a[k]===b[k]);
const validId = id => (typeof id==='string' && id.length>0) || Number.isSafeInteger(id);
const dayMs = 86400000;
function check(ok,msg) { if (!ok) throw new Error(msg); }
function timestamp(date) {
  const n = Date.parse(date+'T00:00:00Z');
  check(Number.isFinite(n) && new Date(n).toISOString().slice(0,10)===date, 'Choose a valid date.');
  return n;
}
const weekday = date => (new Date(timestamp(date)).getUTCDay()+6)%7;
const addDays = (date,n) => new Date(timestamp(date)+n*dayMs).toISOString().slice(0,10);
function value(b) {
  check(typeof b?.name==='string' && b.name.trim(), 'Enter a block name.');
  check(Number.isInteger(b.start) && Number.isInteger(b.end) && b.start>=0 && b.start<b.end && b.end<=1440,
        'Choose an end time after the start, within the same day.');
  check(Number.isInteger(b.type) && b.type>=0,'Choose a block type.');
  const data={name:b.name.trim(),start:b.start,end:b.end,type:b.type};
  if(b.category!==undefined){
    check(typeof b.category==='string'&&b.category.trim()&&!/[\r\n\0]/.test(b.category),'Choose a valid category.');
    data.category=b.category.trim();
  }
  return data;
}
function defaults(s,date) {
  const dow=weekday(date), out=[];
  for (const rule of s?.rules || []) {
    if (!rule.days.includes(dow) || rule.from>date) continue;
    let active=rule;
    for (const change of rule.changes || []) {
      if (change.date<=date && weekday(change.date)===dow &&
          (active===rule || change.date>active.date)) active=change;
    }
    if (!active.stop) out.push({id:rule.id,days:rule.days.slice(),...value(active)});
  }
  return out.sort(byTime);
}
function list(s,date) {
  const day=s?.dates?.[date];
  const items=day?.items || [];
  const hidden=new Set([...(day?.skip || []),...items.map(keyOf)]);
  return defaults(s,date).filter(b=>!hidden.has(b.id)).concat(items.map(b=>({...b}))).sort(byTime);
}
function repeats(s,date,b) {
  return defaults(s,addDays(date,7)).some(r=>r.id===keyOf(b) && same(r,b));
}
function checkSlots(blocks,where) {
  for (let i=1;i<blocks.length;i++) {
    const a=blocks[i-1],b=blocks[i];
    check(a.end<=b.start,where+' · '+a.name+' overlaps '+b.name+'.');
  }
}
function validate(s) {
  const rules=s?.rules ?? [], dates=s?.dates ?? {};
  check(Array.isArray(rules) && dates && typeof dates==='object' && !Array.isArray(dates),'Invalid saved calendar.');
  const boundaries=new Set(), ids=new Set();
  for (const r of rules) {
    check(validId(r?.id) && !ids.has(r.id),'Duplicate or invalid weekly block ID.');
    ids.add(r.id);
    value(r);
    check(Array.isArray(r.days) && r.days.length && r.days.every(n=>Number.isInteger(n) && n>=0 && n<7),
          'Choose at least one valid weekday.');
    if (r.from!=null) {
      const start=weekday(r.from);
      for (const dow of r.days) boundaries.add(addDays(r.from,(dow-start+7)%7));
    }
    const seen=new Set();
    for (const change of r.changes || []) {
      check(!seen.has(change.date) && r.days.includes(weekday(change.date)) && (!r.from || r.from<=change.date),
            'Invalid weekly change date.');
      seen.add(change.date);
      if (!change.stop) value(change);
      boundaries.add(change.date);
    }
  }
  // A weekday's template is constant between its change dates. Check all
  // boundaries, including far-future changes, without expanding infinite weeks.
  for (let i=0;i<7;i++) {
    checkSlots(rules.filter(r=>!r.from && r.days.includes(i)).sort(byTime),
               ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]);
  }
  for (const date of boundaries) checkSlots(defaults(s,date),date);
  for (const [date,day] of Object.entries(dates)) {
    check(Array.isArray(day?.items ?? []) && Array.isArray(day?.skip ?? []),'Invalid saved date '+date+'.');
    const keys=new Set(), itemIds=new Set();
    for (const item of day.items || []) {
      value(item);
      check(validId(item.id) && validId(keyOf(item)) && !itemIds.has(item.id) && !keys.has(keyOf(item)),
            'Duplicate block on '+date+'.');
      keys.add(keyOf(item));itemIds.add(item.id);
    }
    checkSlots(list(s,date),date);
  }
  return true;
}
function changeFuture(s,date,id,change) {
  const from=addDays(date,7), dow=weekday(date);
  let rule=s.rules.find(r=>r.id===id);
  if (!rule) {
    check(!change.stop,'No recurring block to stop.');
    s.rules.push({id,...change,days:[dow],from});
    return;
  }
  check(rule.days.includes(dow),'That block belongs to a different weekday.');
  const changes=(rule.changes || []).filter(c=>c.date<from || weekday(c.date)!==dow);
  // Repeating the same original occurrence again replaces the future rule.
  if (rule.from && from<=rule.from && rule.days.length===1 && !change.stop) {
    // The user may have switched a category block back to a task or Focus.
    if(!change.category)delete rule.category;
    Object.assign(rule,change,{from,changes});
    return;
  }
  rule.changes=changes.concat({...change,date:from});
}
function apply(input,ops) {
  const s=JSON.parse(JSON.stringify(input ?? {}));
  s.rules ??= [];
  s.dates ??= {};
  const used=new Set(s.rules.map(r=>r.id));
  for (const {items=[]} of Object.values(s.dates)) for (const item of items) used.add(item.id);
  const newId=()=>{
    let id;
    do {s.sequence=(Number.isSafeInteger(s.sequence)?s.sequence:0)+1;id='block-'+s.sequence;} while(used.has(id));
    used.add(id);
    return id;
  };
  for (const op of ops) {
    const {kind,date,id}=op;
    timestamp(date);
    const scheduled=list(s,date);
    const current=scheduled.find(b=>b.id===id) || scheduled.find(b=>keyOf(b)===id);
    const key=current?keyOf(current):id;
    const base=defaults(s,date).find(b=>b.id===key);
    if (kind==='repeat' || kind==='stop') {
      check(current || base,'That block is no longer scheduled.');
      changeFuture(s,date,key,kind==='stop'?{stop:true}:value(op.value ?? current ?? base));
      continue;
    }
    const day=s.dates[date] ??= {};
    day.items ??= [];day.skip ??= [];
    if (kind==='restore') {
      check(base,'No weekly default to restore on '+date+'.');
      day.skip=day.skip.filter(k=>k!==key);
      day.items=day.items.filter(b=>keyOf(b)!==key);
      continue;
    }
    check(current || (kind==='put' && id==null),'That block is no longer scheduled.');
    if (kind==='remove') {
      day.items=day.items.filter(b=>keyOf(b)!==key);
      if (base && !day.skip.includes(key)) day.skip.push(key);
      continue;
    }
    check(kind==='put','Unknown calendar operation.');
    const data=value(op.value);
    const item=current && !current.days?{...current,...data}:{id:newId(),...data};
    if(!data.category)delete item.category;
    if (base) item.source=base.id;
    day.items=day.items.filter(b=>keyOf(b)!==keyOf(item)).concat(item);
    if (op.repeat) changeFuture(s,date,keyOf(item),data);
  }
  validate(s);
  return s;
}

module.exports={list,defaults,apply,validate,keyOf,repeats};
