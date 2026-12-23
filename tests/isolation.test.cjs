'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {launch,sample} = require('./mock-obsidian.cjs');
const Q = 'Chosen Hours/Quarters/2026-Q4.md';
const W = 'Chosen Hours/Weeks/2026-W52.md';
const N = 'Chosen Hours/Weeks/2026-W53.md';

test('The release uses one stable identity and a matching compatibility entry', async () => {
  const m=require('../dist/manifest.json');
  assert.equal(m.id,'chosen-hours');
  assert.equal(m.name,'Chosen Hours');
  assert.equal(m.version,require('../package.json').version);
  assert.equal(require('../versions.json')[m.version],m.minAppVersion);
  const ui=await launch({files:{},config:null});
  assert.equal(ui.view.getViewType(),'chosen-hours-view');
  assert.equal(ui.view.getDisplayText(),m.name);
  assert.equal(ui.launchButton('today').textContent,'Open this week');
  await ui.commands['all-weeks']();
  assert.ok(ui.view.browse);
  await ui.ribbon['Open this week']();
  assert.ok(!ui.view.browse);
  assert.equal(ui.view.tab,'week');
  assert.deepEqual(ui.store,{files:{},config:null});
});

test('A new vault opens read-only, then creates just the requested folders and notes',async()=>{
  const store={files:{},config:null};
  const ui=await launch(store);
  for(const tab of ['Time blocks','Plan next week','Tasks','Quarter'])await ui.click(tab);
  assert.deepEqual(store,{files:{},config:null});
  assert.equal(ui.folders.size,0);
  await ui.click('Add goal to Career');
  ui.get('First possible step').value='Select a cover';
  await ui.press('Career goal','Enter','Print a book');
  assert.deepEqual(Object.keys(store.files),[Q]);
  assert.match(store.files[Q],/Select a cover/);
  await ui.click('Plan next week');
  const key='step Select a cover · Career · Print a book';
  await ui.click('Pick '+key);
  assert.deepEqual(Object.keys(store.files),[Q,N]);
  assert.deepEqual([...ui.folders],['Chosen Hours','Chosen Hours/Quarters','Chosen Hours/Weeks']);
  assert.equal(store.config.live.plannerSchema,1);
  await ui.click('Unpick '+key);
  await ui.click('Pick '+key);
  const again=await launch(structuredClone(store),'2026-12-28');
  const box=again.get('Complete Select a cover');
  box.checked=true;
  await again.fire(box,'change');
  assert.match(again.store.files[Q],/\[x\] Select a cover/);
  await again.click('Undo');
  assert.deepEqual(again.store,store);
});

test('Existing week and quarter names at vault root are invisible and untouched',async()=>{
  const unrelated={
    'Weeks/2026-W52.md': sample().files[W],
    'Weeks/2026-W51.md': sample().files[W],
    'Quarters/2026-Q4.md': '# Private notebook\n',
    'Archive/Chosen Hours/Weeks/2026-W51.md': sample().files[W]
  };
  const store={files:{...unrelated},config:null},ui=await launch(store);
  assert.equal(ui.view.weeks().length,0);
  assert.ok(!ui.find('Complete Draft the opening slide'));
  await ui.click('Add task to Other');
  await ui.press('Weekly task','Enter','Buy paper');
  await ui.press('Weekly task','Escape');
  await ui.click('Quarter');
  await ui.click('Add goal to Self');
  await ui.press('Self goal','Enter','Learn calligraphy');
  for(const [name,body] of Object.entries(unrelated))assert.equal(store.files[name],body);
  assert.match(store.files[W],/Buy paper/);
  assert.match(store.files[Q],/Learn calligraphy/);
  assert.ok(ui.writes.every(path=>path===Q||path===W));
  await assert.rejects(ui.view.file('Weeks/../../Elsewhere.md'),/Invalid planner note path/);
});

test('An unrelated or replaced note even inside the folder is protected',async()=>{
  const ui=await launch();
  const body=["# Unrelated","~~~md","## Career","## Self","## Relationship","~~~",""].join("\n");
  ui.store.files[Q]=body;
  await assert.rejects(ui.view.edit('Quarters/2026-Q4.md',{kind:'addGoal',name:'Self',text:'Travel'}),/headings/);
  assert.equal(ui.store.files[Q],body);
  ui.store.files[W]='# Standalone';
  await assert.rejects(ui.view.edit('Weeks/2026-W52.md',{kind:'addGroup',name:'Project'}),/Focus/);
  assert.equal(ui.store.files[W],'# Standalone');
  assert.deepEqual(ui.writes,[]);
});

test('A note moved between lookup and write is left alone, including during Undo',async()=>{
  const ui=await launch();
  const original=ui.app.vault.process;
  const move=()=>{ui.app.vault.process=async(f,fn)=>{f.path='Archive/week.md';return original(f,fn);};};
  const op={kind:'addGroup',name:'Weekend'};
  move();
  await assert.rejects(ui.view.edit('Weeks/2026-W52.md',op),/moved/);
  assert.deepEqual(ui.writes,[]);
  ui.app.vault.process=original;
  await ui.view.edit('Weeks/2026-W52.md',op);
  const snapshot=structuredClone(ui.store);
  move();
  await assert.rejects(ui.view.undo(),/moved/);
  assert.deepEqual(ui.store,snapshot);
});

test('Only changes to the displayed planner note refresh its goals',async()=>{
  const ui=await launch();
  await ui.click('Quarter');
  const rev=ui.view.rev;
  ui.events.modify({path:'Quarters/2026-Q4.md'});
  assert.equal(ui.view.refreshTimer,undefined);
  ui.store.files[Q]=ui.store.files[Q].replace('Choose six prints','Choose five prints');
  ui.events.modify({path:Q});
  await new Promise(resolve=>setTimeout(resolve,300));
  assert.ok(ui.view.rev>rev);
  assert.ok(ui.find('Complete step Choose five prints'));
  assert.deepEqual(ui.writes,[]);
});
