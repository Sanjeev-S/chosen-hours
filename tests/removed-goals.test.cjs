'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {sample,launch}=require('./mock-obsidian.cjs');
const quarter=require('../src/quarter-model.js');
const {parse}=require('../src/week-model.js');
const {sourceRef}=require('../src/carry-model.js');

const q='Chosen Hours/Quarters/2026-Q4.md',w='Chosen Hours/Weeks/2026-W53.md';
const title='Publish a portfolio',step='Choose six prints',suffix=' · Career · '+title;
const pick='Pick step '+step+suffix,restore='Restore Career · '+title;
const marker='**Removed** %%lw-removed%% ';
async function ask(ui,name=title){
  await ui.click('Edit goal '+name);
  await ui.click('Remove');
}
async function remove(ui,name){
  await ask(ui,name);
  await ui.click('Remove goal');
}
async function recover(ui,label=restore){
  const archive=ui.root.querySelector('.lw-removed-goals');
  assert.equal(archive.tag,'details');
  archive.open=true;
  await ui.click(label,archive);
}

test('Goal removal confirms the saved goal and all steps, defaults to Keep, and protects a draft',async()=>{
  const ui=await launch();
  await ui.click('Quarter');
  await ask(ui);
  const askBox=ui.root.querySelector('.lw-confirm');
  assert.match(askBox.textContent,/Publish a portfolio.*vision.*3 steps.*Weekly tasks.*links.*Undo/);
  assert.equal(ui.doc.activeElement,ui.get('Keep goal'));
  await ui.fire(ui.doc.activeElement,'keydown',{key:'Escape'});
  assert.equal(ui.doc.activeElement,ui.get('Career goal'));
  assert.ok(!ui.find('Remove goal'));
  await ui.click('Remove');
  await ui.click('Keep goal');
  const vision=ui.get('What success looks like');
  vision.value='An unsaved change';
  await ui.fire(ui.get('Remove'),'click',{},/Save or cancel/);
  assert.equal(vision.value,'An unsaved change');
  assert.ok(!ui.find('Remove goal'));
  await ui.click('Cancel');
  assert.deepEqual(ui.store,sample());
  assert.deepEqual(ui.writes,[]);
});

test('Remove hides the full subtree including completed children and preserves picked copies and exact Undo',async()=>{
  const ui=await launch();
  await ui.click('Plan next week');
  await ui.click(pick);
  const before=structuredClone(ui.store),count=ui.writes.length;
  await ui.click('Quarter');
  await remove(ui);
  assert.equal(ui.doc.activeElement,ui.get('Undo'));
  assert.deepEqual(ui.writes.slice(count),[q]);
  const expected=structuredClone(before);
  expected.files[q]=expected.files[q].replace(title,marker+title);
  assert.deepEqual(ui.store,expected);
  assert.ok(!ui.find('Edit goal '+title));
  assert.ok(!ui.find('Edit step '+step));
  assert.ok(ui.find('Edit goal Teach a photo workshop'));
  await ui.click('Show completed (3)');
  assert.ok(!ui.find('Reopen step Choose a theme'));
  await ui.click('Plan next week');
  assert.ok(!ui.find('Unpick step '+step+suffix));
  assert.ok(!ui.find('Pick step Write the captions'+suffix));
  assert.ok(!ui.root.querySelector('.lw-removed-goals'));
  assert.ok(ui.find('Unpick '+step));
  await ui.fire(ui.get('Tasks'),'keydown',{key:'z',metaKey:true});
  assert.deepEqual(ui.store,before);
  assert.ok(ui.find('Unpick step '+step+suffix));
});

test('A carried weekly copy can complete an archived source across years. Restore keeps that check after reload',async()=>{
  const ui=await launch();
  await ui.click('Plan next week');
  await ui.click(pick);
  const raw=ui.store.files[q],originalWeek=ui.store.files[w];
  const task=parse(originalWeek).groups.flatMap(g=>g.tasks).find(t=>t.text===step);
  const ref=sourceRef(ui.store.config.live.links,task);
  await ui.click('Quarter');
  await remove(ui);
  const archived=ui.store.files[q];
  const next=await launch(structuredClone(ui.store),'2026-12-28');
  await next.click('Plan next week');
  await next.click('Pick '+step);
  const before=structuredClone(next.store);
  const check=next.get('Complete '+step);
  check.checked=true;
  await next.fire(check,'change');
  const done=s=>s.replace('[ ] '+step+' %%lw-step:'+ref.id,'[x] '+step+' %%lw-step:'+ref.id);
  assert.notEqual(done(archived),archived);
  assert.equal(next.store.files[q],done(archived));
  assert.equal(next.store.files[w],originalWeek);
  assert.deepEqual(next.store.config,before.config);
  const fresh=await launch(structuredClone(next.store));
  await fresh.click('Quarter');
  assert.ok(!fresh.find('Undo'));
  await recover(fresh);
  assert.equal(fresh.store.files[q],done(raw));
  assert.deepEqual(fresh.store.config,before.config);
  assert.deepEqual(fresh.writes,[q]);
  await fresh.click('Show completed (5)');
  assert.ok(fresh.get('Reopen step '+step).checked);
  await fresh.click('Undo');
  assert.deepEqual(fresh.store,next.store);
  await next.click('Undo');
  assert.deepEqual(next.store,before);
});

test('Stale confirmation, missing note, stale restore and intervening edits never overwrite a newer quarter',async()=>{
  for(const missing of [false,true]){
    const ui=await launch();
    await ui.click('Quarter');
    await ask(ui);
    if(missing)delete ui.store.files[q];
    else ui.store.files[q]=ui.store.files[q].replace(step,'Another step');
    const before=structuredClone(ui.store);
    await ui.fire(ui.get('Remove goal'),'click',{},missing?/moved or was deleted/:/quarter changed/);
    assert.deepEqual(ui.writes,[]);
    assert.deepEqual(ui.store,before);
    assert.ok(!ui.find('Undo'));
  }
  const ui=await launch();
  await ui.click('Quarter');
  await remove(ui);
  ui.store.files[q]+='\nKeep this change\n';
  const before=structuredClone(ui.store);
  ui.root.querySelector('.lw-removed-goals').open=true;
  await ui.fire(ui.get(restore),'click',{},/quarter changed/);
  await ui.fire(ui.get('Undo'),'click',{},/Undo would overwrite/);
  assert.deepEqual(ui.writes,[q]);
  assert.deepEqual(ui.store,before);
});

test('Legacy bare goals, mixed whitespace, child notes and fenced content round trip without reconstruction',()=>{
  const text=['## Career','-   '+title+'  ','  **Vision** A [[Gallery]]','  - [ ] '+step,
    '\t  - [x] A grandchild','','  ~~~','  - [ ] Code','  ~~~','  More prose',
    '- [ ] Unrelated','## Self','- [X] '+title,'## Relationship'].join('\r\n');
  const area=raw=>quarter.parseQuarter(raw).areas[0],goal=area(text).goals[0];
  const raw=quarter.transform(text,{...goal,kind:'removeGoal',name:'Career',snapshot:text});
  assert.equal(raw,text.replace(title,marker+title));
  assert.equal(area(raw).goals[0].text,'Unrelated');
  assert.equal(area(raw).removed[0].steps.length,1);
  assert.equal(quarter.parseQuarter(raw).areas[1].goals[0].text,title);
  assert.throws(()=>quarter.transform(raw,{kind:'addGoal',name:'Career',text:title}),/Removed goals/);
  assert.throws(()=>quarter.transform(text,{kind:'addGoal',name:'Self',text:marker+'Example'}),/reserved/);
  assert.throws(()=>quarter.transform(raw,{kind:'addStep',name:'Career',goal,text:'New'}),/goal changed/);
  assert.throws(()=>quarter.bind(raw,{source:['Quarters/2026-Q4.md','Career',title,step],
    goalLine:goal.line,line:goal.steps[0].line},'a'.repeat(32)),/source changed/);
  assert.equal(quarter.transform(raw,{...area(raw).removed[0],kind:'restoreGoal',name:'Career',snapshot:raw}),text);
});

test('Completed goals restore as completed even when the new view initially hides completed items',async()=>{
  const ui=await launch(),name='Plan a family trip';
  await ui.click('Quarter');
  await ui.click('Show completed (4)');
  await remove(ui,name);
  const fresh=await launch(structuredClone(ui.store));
  await fresh.click('Quarter');
  await recover(fresh,'Restore Relationship · '+name);
  assert.equal(fresh.get('Reopen goal '+name).tag,'button');
  assert.ok(fresh.get('Reopen goal '+name).closest('.lw-completed-goal'));
  assert.equal(fresh.doc.activeElement,fresh.get('Edit goal '+name));
  assert.deepEqual(fresh.store,sample());
});

test('An archived namesake still prevents unsafe legacy confirmation and retains every old mapping',async()=>{
  const store=structuredClone(require('./legacy-synthetic.json'));
  store.files[q]=store.files[q].replace('## Self','- [ ] '+title+'\n  - [ ] '+step+'\n\n## Self');
  const before=structuredClone(store);
  const ui=await launch(store);
  await ui.click('Quarter');
  await remove(ui);
  await ui.click('Plan next week');
  assert.ok(!ui.find('Confirm source for '+step+suffix));
  assert.match(ui.root.textContent,/Check copies/);
  assert.deepEqual(store.config,before.config);
  assert.equal(store.files[w],before.files[w]);
  await ui.click('Quarter');
  await ui.click('Edit goal '+title);
  await ui.press('Career goal','Enter','Another portfolio');
  assert.match(store.files[q],/Another portfolio/);
  assert.deepEqual(store.config,before.config);
  await ui.click('Undo');
  await ui.click('Undo');
  assert.deepEqual(store,before);
});

test('Restore controls distinguish two removed goals with identical titles in the same area',async()=>{
  const store=sample();
  store.files[q]=['## Career','- '+title,'  - [ ] A','- '+title,'  - [ ] B','## Self','## Relationship'].join('\n');
  const ui=await launch(store);
  await ui.click('Quarter');
  await remove(ui);
  await remove(ui);
  assert.ok(ui.find(restore+' · line 2'));
  await recover(ui,restore+' · line 4');
  assert.ok(ui.find('Edit step B'));
  assert.ok(!ui.find('Edit step A'));
});
