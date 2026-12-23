'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {sample,launch}=require('./mock-obsidian.cjs');
const quarter=require('../src/quarter-model.js'), week=require('../src/week-model.js');
const carry=require('../src/carry-model.js');
const fs=require('node:fs'),path=require('node:path');
const Q='Chosen Hours/Quarters/2026-Q4.md',Q1='Chosen Hours/Quarters/2027-Q1.md';
const W='Chosen Hours/Weeks/2026-W53.md',W1='Chosen Hours/Weeks/2027-W01.md',W2='Chosen Hours/Weeks/2027-W02.md';
const goal='Publish a portfolio',title='Choose six prints',suffix=' · Career · '+goal;
const pick='Pick step '+title+suffix;
const reopen=store=>launch(JSON.parse(JSON.stringify(store)));
const linked=(ui,file=W)=>week.parse(ui.store.files[file]).groups.flatMap(g=>g.tasks)
  .find(t=>carry.sourceRef(ui.store.config.live.links,t));
const toggle=async(ui,name=title,done=true,message,group)=>{
  const box=ui.get('Complete '+name,group);box.checked=done;
  return ui.fire(box,'change',{},message);
};
async function picked(store=sample()){
  const ui=await launch(store);
  await ui.click('Plan next week');await ui.click(pick);
  return ui;
}
const origin=(ui,file=W)=>carry.sourceRef(ui.store.config.live.links,linked(ui,file));
test('First pick binds one unchecked row. Undo restores original Markdown and clears the pointer',async()=>{
  const ui=await picked(),files=ui.store.files;
  assert.equal(files[Q].replace(/ %%lw-step:[a-f0-9]{32}%%/,''),sample().files[Q]);
  assert.ok(origin(ui).id);
  await ui.click('Undo');
  assert.deepEqual(files,sample().files);
  assert.deepEqual(ui.store.config.live.links,{});
  await ui.click(pick); const ref=origin(ui);
  await ui.click('Unpick step '+title+suffix);
  assert.equal(linked(ui),undefined);
  await ui.click(pick); assert.deepEqual(origin(ui),ref);
});
test('Two carryovers, weekly and source edits, reload and new year route to only the original source',async()=>{
  const store=sample();
  store.files[Q1]=store.files[Q1].replace('Host a community exhibit',goal).replace('Ask the gallery for dates',title);
  const ui=await picked(store),first=origin(ui);
  await ui.click('Open week');
  await ui.click('Edit '+title);await ui.press('Edit task','Enter','Shortlist the prints');
  await ui.press('Weekly task','Escape');
  await ui.click('Quarter');
  await ui.click('Edit step '+title);await ui.press('Edit step','Enter','Review the contact sheet');
  await ui.click('Edit goal '+goal);await ui.press('Career goal','Enter','Portfolio for clients');
  assert.match(store.files[Q],/Review the contact sheet %%lw-step:/);
  assert.equal(carry.vision(store.config.live.links,linked(ui))[2],'Portfolio for clients');
  await ui.click('Plan next week');
  await ui.click('Pick Shortlist the prints');
  assert.deepEqual(origin(ui,W1),first);
  await ui.click('Open week');await ui.click('Plan next week');await ui.click('Pick all open tasks');
  assert.deepEqual(origin(ui,W2),first);
  assert.equal(new Set([W,W1,W2].map(f=>linked(ui,f).pickId)).size,3);
  const fresh=await reopen(store);
  const before=structuredClone(fresh.store);
  await fresh.click('All weeks');await fresh.click('Open 2027-W02');
  await toggle(fresh,'Shortlist the prints');
  assert.equal(fresh.store.files[Q],before.files[Q].replace('[ ] Review the contact sheet','[x] Review the contact sheet'));
  assert.equal(linked(fresh,W2).done,true);
  for(const f of Object.keys(before.files))if(![Q,W2].includes(f))assert.equal(fresh.store.files[f],before.files[f]);
  assert.deepEqual(fresh.store.config,before.config);
  const again=await reopen(fresh.store);
  assert.equal(linked(again,W2).done,true);
  assert.equal(again.store.files[Q],fresh.store.files[Q]);
  await fresh.click('Time blocks');await fresh.fire(fresh.get('Tasks'),'keydown',{key:'z',metaKey:true});
  assert.deepEqual(fresh.store,before);
});
test('A weekly uncheck is local, other copies keep their states, already completed sources stay checked on Undo',async()=>{
  const ui=await picked();
  await ui.click('Open week');await ui.click('Plan next week');await ui.click('Pick '+title);
  await toggle(ui);const done=ui.store.files[Q];
  assert.ok(done.includes('[x] '+title));
  assert.equal(linked(ui,W).done,false);
  await toggle(ui,title,false);
  assert.equal(ui.store.files[Q],done);
  await toggle(ui);await ui.click('Undo');
  assert.equal(ui.store.files[Q],done);assert.equal(linked(ui,W1).done,false);
  await ui.click('Previous quarter');await ui.click('Quarter');
  await ui.click('Show completed (5)');
  const step=ui.get('Reopen step '+title);step.checked=false;await ui.fire(step,'change');
  assert.equal(linked(ui,W1).done,false);assert.equal(linked(ui,W).done,false);
});
test('A checked source in Quarter never completes a weekly copy',async()=>{
  const ui=await picked(),copy=ui.store.files[W];
  await ui.click('Quarter');const box=ui.get('Complete step '+title);
  box.checked=true;await ui.fire(box,'change');
  assert.equal(ui.store.files[W],copy);
  await ui.click('Plan next week');
  assert.equal(ui.find(pick),undefined);assert.ok(ui.find('Unpick '+title));
});
test('Identical sibling titles, same goal name across axes, and edited or reordered Markdown keep distinct identities',async()=>{
  const store=sample();
  store.files[Q]=['## Career','- [ ] '+goal,'  - [ ] '+title,'  - [ ] '+title,'## Self','- [ ] '+goal,'  - [ ] '+title,'## Relationship',''].join('\r\n');
  const ui=await launch(store);await ui.click('Plan next week');
  const buttons=()=>ui.root.all().filter(n=>n.attrs['aria-label']===pick);
  await ui.fire(buttons()[1],'click');
  const second=origin(ui);
  await ui.fire(buttons()[0],'click');
  await ui.click('Pick step '+title+' · Self · '+goal);
  const rows=week.parse(store.files[W]).groups.find(g=>g.name===goal).tasks;
  assert.equal(rows.length,3);
  assert.equal(new Set(rows.map(r=>carry.sourceRef(store.config.live.links,r).id)).size,3);
  const lines=store.files[Q].split('\r\n');[lines[2],lines[3]]=[lines[3],lines[2]];
  lines[2]=lines[2].replace(title,'Select negatives');lines[1]='- [ ] New heading';
  const renamed=store.files[Q]=lines.join('\r\n');
  assert.ok(lines[2].includes(second.id));
  await ui.click('Open week');await toggle(ui);
  assert.equal(store.files[Q],renamed.replace('[ ] Select negatives','[x] Select negatives'));
  assert.equal(store.files[Q].split('[x]').length,2);
});
for(const reason of ['missing file','new step with reused text','duplicate marker','moved note','missing metadata','conflicting pointers']){
  test('Check weekly only, warn and avoid creating or retargeting a source on '+reason,async()=>{
    const ui=await picked(),store=ui.store;
    const ref=origin(ui),marker='%%lw-step:'+ref.id+'%%';
    if(reason==='missing file')delete store.files[Q];
    if(reason==='new step with reused text')store.files[Q]=store.files[Q].replace(marker,'');
    if(reason==='duplicate marker')store.files[Q]=store.files[Q].replace('Write the captions','Write the captions '+marker);
    if(reason==='moved note'){store.files['Archive/Q4.md']=store.files[Q];delete store.files[Q];}
    if(reason==='missing metadata')delete store.config.live.links;
    if(reason==='conflicting pointers')store.config.live.links['step:'+linked(ui).pickId]='v1:'+Q1.slice('Chosen Hours/'.length)+':'+ref.id;
    const fresh=await reopen(store),before=structuredClone(fresh.store);
    await fresh.click('Following week');await toggle(fresh,title,true,/Checked this week only/);
    assert.deepEqual(fresh.writes,[W]);
    assert.match(fresh.store.files[W],/\[x\] Choose six prints/);
    await fresh.click('Undo');assert.deepEqual(fresh.store,before);
  });
}
test('Two occurrences of the same weekly token cannot propagate or remove a sibling link',async()=>{
  const ui=await picked(),files=ui.store.files;
  files[W]=files[W].replace('Confirm the room','Confirm the room %%lw-pick:'+linked(ui).pickId+'%%');
  const before=structuredClone(ui.store);
  await ui.click('Open week');await toggle(ui,title,true,/ambiguous/);
  assert.equal(files[Q],before.files[Q]);
  await ui.fire(ui.get('Delete '+title),'click',{},/Ambiguous weekly/);
  assert.deepEqual(ui.store.config,before.config);
});
test('Explicit Undo refuses to clobber a later independent edit to either note',async()=>{
  for(const file of [Q,W]){
    const ui=await picked();await toggle(ui);
    ui.store.files[file]+='\nPreserve me\n';
    const before=structuredClone(ui.store);
    await ui.fire(ui.get('Undo'),'click',{},/Undo cancelled/);
    assert.deepEqual(ui.store,before);
  }
});
test('A failing second write compensates the first and does not create a partial Undo entry',async()=>{
  const ui=await picked(),before=structuredClone(ui.store),process=ui.app.vault.process;
  ui.app.vault.process=async(f,action)=>{if(f.path===Q)throw Error('test write failure');return process(f,action);};
  await toggle(ui,title,true,/test write failure/);
  assert.deepEqual(ui.store,before);
  assert.equal(ui.view.log.length,1);assert.equal(ui.get('Complete '+title).checked,false);
});
test('A failed metadata save on first pick rolls back the step marker and destination',async()=>{
  const ui=await launch(),before=structuredClone(ui.store);await ui.click('Plan next week');
  ui.plugin.saveData=async()=>{throw Error('test metadata failure');};
  await ui.fire(ui.get(pick),'click',{},/test metadata failure/);
  assert.deepEqual(ui.store,before);assert.equal(ui.view.log.length,0);
});
test('Guard rejects a stale Board snapshot before binding a source',async()=>{
  const ui=await launch();await ui.click('Plan next week');
  ui.store.files[Q]+='\nLater edit\n';const expected=structuredClone(ui.store);
  await ui.fire(ui.get(pick),'click',{},/quarterly plan changed/);
  assert.deepEqual(ui.store,expected);assert.deepEqual(ui.writes,[]);
});
test('Checking a task from the prior-week picker has the same linkage as Plan next week',async()=>{
  const ui=await picked();await ui.click('Open week');await ui.click('Following week');
  await ui.fire(ui.root.querySelector('.lw-picker'),'click');await ui.click('Pick all open tasks');
  await toggle(ui);assert.equal(origin(ui,W1).id,origin(ui).id);
  assert.match(ui.store.files[Q],/\[x\] Choose six prints/);
});
test('Package source and styles match the compiled release and exclude seed data',()=>{
  const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
  const folder='dist/';
  assert.equal(read(folder+'main.js'),require('../src/bundle.cjs').source());
  assert.equal(read(folder+'styles.css'),['planner.css','weekly-blocks.css','block-grid.css'].map(x=>read('src/'+x)).join('\n'));
  assert.equal(read(folder+'manifest.json'),read('manifest.json'));
  assert.deepEqual(fs.readdirSync(path.join(__dirname,'..',folder)).sort(),['main.js','manifest.json','styles.css']);
});
test('A direct linked completion through Plan leaves siblings, goal, and all weekly history alone',async()=>{
  const ui=await picked(),before=structuredClone(ui.store);
  await toggle(ui);
  assert.equal(ui.store.files[Q],before.files[Q].replace('[ ] '+title,'[x] '+title));
  assert.equal(ui.store.files[W],before.files[W].replace('[ ] '+title,'[x] '+title));
  assert.ok(!ui.find('Unpick step '+title+suffix));assert.ok(ui.find('Unpick '+title));
  assert.ok(ui.find('Pick step Write the captions'+suffix));
  await ui.click('Undo');assert.deepEqual(ui.store,before);
});
test('Deletion followed by recreation with identical spelling cannot retarget an older copy',async()=>{
  const ui=await picked();
  await ui.click('Quarter');await ui.click('Edit step '+title);await ui.click('Remove');
  await ui.click('Add step to '+goal);await ui.press('New step','Enter',title);
  const before=ui.store.files[Q];assert.doesNotMatch(before,/%%lw-step:/);
  await ui.click('Following week');await ui.click('Tasks');await toggle(ui,title,true,/Checked this week only/);
  assert.equal(ui.store.files[Q],before);
});
test('Changed source during a linked transaction preserves the concurrent change and compensates only the week',async()=>{
  const ui=await picked(),before=structuredClone(ui.store);
  const process=ui.app.vault.process;
  ui.app.vault.process=async(f,fn)=>{
    if(f.path===Q)ui.store.files[Q]+='\nConcurrent edit';
    return process(f,fn);
  };
  await toggle(ui,title,true,/plan changed/);
  assert.equal(ui.store.files[W],before.files[W]);assert.equal(ui.store.files[Q],before.files[Q]+'\nConcurrent edit');
});
test('Undo failure after restoring the quarter re-applies its check and preserves history for retry',async()=>{
  const ui=await picked();await toggle(ui);
  const before=structuredClone(ui.store),process=ui.app.vault.process;
  ui.app.vault.process=async(f,fn)=>{if(f.path===W)throw Error('undo write failed');return process(f,fn);};
  await ui.fire(ui.get('Undo'),'click',{},/undo write failed/);
  assert.deepEqual(ui.store,before);assert.equal(ui.view.log.length,2);
  ui.app.vault.process=process;await ui.click('Undo');assert.equal(linked(ui).done,false);
});
test('New user-created steps with a link retain their exact wording across edits and completion',async()=>{
  const ui=await launch();
  await ui.click('Quarter');await ui.click('Add step to '+goal);
  await ui.press('New step','Enter','Send the [[Workshop outline|outline]] today');
  await ui.click('Plan next week');await ui.click('Pick step Send the outline today'+suffix);
  const ref=origin(ui);assert.ok(ref);
  await ui.click('Quarter');await ui.click('Edit step Send the outline today');
  await ui.press('Edit step','Enter','Send [[Workshop outline|references]]');
  await ui.click('Plan next week');
  assert.ok(ui.find('Unpick step Send references'+suffix));
  await toggle(ui,'Send the outline today');
  assert.ok(ui.store.files[Q].includes('[x] Send [[Workshop outline|references]] %%lw-step:'+ref.id+'%%'));
});
