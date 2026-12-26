'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {launch,sample}=require('./mock-obsidian.cjs');
const week=require('../src/week-model'),quarter=require('../src/quarter-model');
const {sourceRef,vision}=require('../src/carry-model');
const Q='Chosen Hours/Quarters/2026-Q4.md',Q1='Chosen Hours/Quarters/2027-Q1.md';
const W='Chosen Hours/Weeks/2026-W53.md',W1='Chosen Hours/Weeks/2027-W01.md',W2='Chosen Hours/Weeks/2027-W02.md';
const name='Join a pottery class',pick='Pick goal '+name+' · Self',unpick='Unpick goal '+name+' · Self';
const board=[
  '## Career','','- [ ] Publish four prints','  - [x] Choose paper','  - [ ] Send proofs',
  '- [x] Run a workshop','  - [x] Order materials','  - [x] Book a studio','',
  '## Self','','- [x] Learn weaving','- [ ] '+name,'',
  '## Relationship','','- [ ] Host a picnic','- [x] Plan a trip',''
].join('\n');
function storeFor(raw=board){
  const store=sample();
  store.files[Q]=raw;
  return store;
}
async function open(store=storeFor()){
  const ui=await launch(store);
  await ui.click('Plan next week');
  return ui;
}
async function picked(store){
  const ui=await open(store);await ui.click(pick);return ui;
}
const group=(store,file=W,area='Self')=>week.parse(store.files[file]).groups.find(g=>g.name===area);
const ref=(store,file=W)=>sourceRef(store.config.live.links,group(store,file).tasks.find(t=>t.pickId));
async function check(ui,title=name,expected,done=true){
  const box=ui.get('Complete '+title);box.checked=done;
  await ui.fire(box,'change',{},expected);
}

test('Six goals, four steps, six completed items and exactly three open choices in a fresh vault',async()=>{
  const store={files:{[Q]:board},config:null};
  const ui=await launch(store);
  await ui.click('Quarter');await ui.click('Show completed (6)');
  assert.equal(ui.root.querySelectorAll('.lw-vision').length,6);
  assert.equal(ui.root.querySelectorAll('.lw-step').length,4);
  await ui.click('Plan next week');
  assert.deepEqual(ui.writes,[]);
  assert.deepEqual(ui.root.querySelectorAll('.lw-pick').map(n=>n.attrs['aria-label']),[
    'Pick step Send proofs · Career · Publish four prints',pick,'Pick goal Host a picnic · Relationship'
  ]);
  assert.ok(ui.find('Add step to '+name+' in Quarter'));
  await ui.click(pick);await ui.click('Pick goal Host a picnic · Relationship');
  await ui.click('Pick step Send proofs · Career · Publish four prints');
  assert.deepEqual(Object.keys(store.files),[Q,W]);
  for(const [axis,title] of [['Self',name],['Relationship','Host a picnic'],['Publish four prints','Send proofs']]){
    const tasks=group(store,W,axis).tasks;
    assert.equal(tasks.length,1);assert.equal(tasks[0].text,title);assert.equal(tasks[0].done,false);
  }
  assert.equal(store.files[Q].replace(/ %%lw-(goal|step):[a-f0-9]{32}%%/g,''),board);
  assert.equal(group(store,W,name),undefined);
  assert.ok(!ui.root.textContent.includes('%%lw-'));
  await check(ui);
  assert.ok(!ui.find(unpick));assert.ok(ui.find('Unpick '+name));
  assert.match(store.files[Q],/\[x\] Join a pottery class %%lw-goal:/);
  await ui.click('Undo');assert.ok(ui.find(unpick));
  await ui.click('Tasks');assert.equal(ui.root.querySelector('.lw-goals'),null);
});

test('Unpick and delete target one copy, preserve manual tasks, reuse the area and allow re-pick after reload',async()=>{
  const store=storeFor();
  store.files[W]=week.transform(store.files[W],{kind:'pick',name:'SELF',text:'Handwritten plan'});
  const ui=await picked(store),marked=store.files[Q];
  assert.equal(group(store,W,'SELF').tasks.length,2);
  const first=group(store,W,'SELF').tasks.find(t=>t.pickId);
  const original=sourceRef(store.config.live.links,first);
  assert.equal(original.isGoal,true);
  const again=await open(structuredClone(store));
  await again.click(unpick);
  assert.deepEqual(group(again.store,W,'SELF').tasks.map(t=>t.text),['Handwritten plan']);
  assert.equal(again.store.files[Q],marked);
  await again.click(pick);
  const copy=group(again.store,W,'SELF').tasks.find(t=>t.pickId);
  assert.notEqual(copy.pickId,first.pickId);assert.deepEqual(sourceRef(again.store.config.live.links,copy),original);
  await again.click('Open week');await again.click('Delete '+name);
  await again.click('Previous week');await again.click('Plan next week');assert.ok(again.find(pick));
  await again.click('Undo');assert.ok(again.find(unpick));
  await ui.click('Undo');assert.equal(store.files[Q],board);
  assert.deepEqual(store.config.live.links,{});
});

test('Manual matches and completed-only child lists never offer direct picks or destructive Unpick',async()=>{
  const store=storeFor(board.replace('[ ] Send proofs','[x] Send proofs'));
  store.files[W]=week.transform(store.files[W],{kind:'pick',name:'Self',text:name});
  const ui=await open(store);
  assert.ok(!ui.find(pick)&&!ui.find(unpick)&&!ui.find('Unpick '+name));
  assert.match(ui.root.textContent,/On list/);
  assert.ok(!ui.find('Pick goal Publish four prints · Career'));
  assert.ok(ui.find('Add step to Publish four prints in Quarter'));
  assert.deepEqual(ui.writes,[]);
});

test('Adding steps after Pick keeps Unpick, prevents whole-goal completion and lets the step be picked',async()=>{
  const ui=await picked();
  await ui.click('Add step to '+name+' in Quarter');
  await ui.press('New step','Enter','Choose a date');
  await ui.click('Plan next week');
  const before=ui.store.files[Q];
  assert.ok(ui.find(unpick));
  await check(ui,name,/Checked this week only.*now has steps/);
  assert.equal(ui.store.files[Q],before);
  await ui.click('Undo');await ui.click(unpick);
  assert.ok(!ui.find(pick));
  await ui.click('Pick step Choose a date · Self · '+name);
  await check(ui,'Choose a date');
  assert.match(ui.store.files[Q],/\[x\] Choose a date/);
  assert.match(ui.store.files[Q],/\[ \] Join a pottery class/);
  assert.ok(!ui.find(pick));
});

test('Renames, links, two carries, year rollover, persistence, undo and local uncheck preserve the exact source',async()=>{
  const store=storeFor(board.replace(name,name+'\n  **Vision** Make a useful mug.'));
  store.files[Q1]=board;
  const ui=await picked(store),original=ref(store);
  await ui.click('Quarter');await ui.click('Edit goal '+name);
  await ui.press('Self goal','Enter','Learn [[Studio|pottery]]');
  assert.ok(store.files[Q].includes('Learn [[Studio|pottery]] %%lw-goal:'+original.id+'%%\n  **Vision** Make a useful mug.'));
  assert.deepEqual(vision(store.config.live.links,group(store).tasks[0]),['Quarters/2026-Q4.md','Self','Learn [[Studio|pottery]]','']);
  await ui.click('Plan next week');assert.ok(ui.find('Unpick goal Learn pottery · Self'));
  await ui.click('Open week');await ui.click('Edit '+name);await ui.press('Edit task','Enter','Register at the studio');
  await ui.press('Weekly task','Escape');
  await ui.click('Plan next week');await ui.click('Pick Register at the studio');
  await ui.click('Open week');await ui.click('Plan next week');await ui.click('Pick all open tasks');
  assert.deepEqual(ref(store,W1),original);assert.deepEqual(ref(store,W2),original);
  const next=await launch(structuredClone(store),'2027-01-11');
  await check(next,'Register at the studio');
  assert.equal(next.store.files[Q],store.files[Q].replace('[ ] Learn [[Studio','[x] Learn [[Studio'));
  for(const file of [Q1,W,W1])assert.equal(next.store.files[file],store.files[file]);
  await check(next,'Register at the studio',undefined,false);
  assert.match(next.store.files[Q],/\[x\] Learn \[\[Studio/);
  await next.click('Undo');await next.click('Undo');assert.deepEqual(next.store,store);
});

test('Same-named goals and steps keep separate identities across hand edits and archiving',async()=>{
  const raw=board.replace('Send proofs',name).replace('Host a picnic',name).replaceAll('\n','\r\n');
  const ui=await picked(storeFor(raw)),id=ref(ui.store).id;
  await ui.click('Pick goal '+name+' · Relationship');
  await ui.click('Pick step '+name+' · Career · Publish four prints');
  await ui.click('Quarter');
  const self=ui.root.querySelectorAll('.lw-area')[1];
  await ui.click('Edit goal '+name,self);await ui.click('Remove');await ui.click('Remove goal');
  ui.store.files[Q]=ui.store.files[Q].replace(name+' %%lw-goal:'+id,'Reworded %%lw-goal:'+id);
  const prior=ui.store.files[Q];
  await ui.click('Plan next week');
  const box=ui.get('Complete '+name,ui.group('Self'));box.checked=true;await ui.fire(box,'change');
  assert.equal(ui.store.files[Q],prior.replace('[ ] **Removed**','[x] **Removed**'));
  await ui.click('Quarter');await ui.click('Restore Self · Reworded');
  assert.ok(ui.find('Reopen goal Reworded'));
});

for(const problem of ['missing marker','duplicate marker','wrong type','missing data','missing quarter']){
  test('Direct goal checks stay local on '+problem,async()=>{
    const ui=await picked(),store=ui.store,link=ref(store),marker='%%lw-goal:'+link.id+'%%';
    const key='step:'+group(store).tasks[0].pickId;
    if(problem==='missing marker')store.files[Q]=board;
    if(problem==='duplicate marker')store.files[Q]=store.files[Q].replace('Host a picnic','Host a picnic '+marker);
    if(problem==='wrong type')store.config.live.links[key]=link.key.replace('goal-v1:','v1:');
    if(problem==='missing data')delete store.config.live.links[key];
    if(problem==='missing quarter')delete store.files[Q];
    const fresh=await launch(structuredClone(store),'2026-12-28');
    await check(fresh,name,/Checked this week only/);
    assert.deepEqual(fresh.writes,[W]);assert.equal(fresh.store.files[Q],store.files[Q]);
    await fresh.click('Undo');assert.deepEqual(fresh.store,store);
  });
}

test('Conflicting edits and failed link storage cannot leave a partial goal binding',async()=>{
  const ui=await open();
  ui.store.files[Q]+='\nLater edit\n';
  await ui.fire(ui.get(pick),'click',{},/quarterly plan changed/);
  assert.deepEqual(ui.writes,[]);
  const fresh=await open(),before=structuredClone(fresh.store);
  fresh.plugin.saveData=async()=>{throw Error('Simulated save failure');};
  await fresh.fire(fresh.get(pick),'click',{},/Simulated save failure/);
  assert.deepEqual(fresh.store,before);assert.equal(fresh.view.log.length,0);
  assert.throws(()=>quarter.transform(board,{kind:'addGoal',name:'Self',text:'Bad %%lw-goal:abc%%'}),/reserved/);
});
