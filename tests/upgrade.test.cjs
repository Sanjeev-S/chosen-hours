'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {launch,sample}=require('./mock-obsidian.cjs');
const {parse}=require('../src/week-model');
const {sourceRef}=require('../src/carry-model');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const version='dist/',current=read(version+'main.js');
const q='Chosen Hours/Quarters/2026-Q4.md',w='Chosen Hours/Weeks/2026-W53.md',w1='Chosen Hours/Weeks/2027-W01.md';
const name='Choose six prints',info=name+' · Career · Publish a portfolio',approve='Confirm source for '+info;
const weekly=store=>parse(store.files[w]).groups.flatMap(g=>g.tasks).find(t=>t.text===name);
const snapshot=s=>JSON.parse(JSON.stringify(s));
async function legacySample(){
  return JSON.parse(read('tests/legacy-synthetic.json'));
}
async function upgrade(){
  const prior=await legacySample(),store=snapshot(prior);
  const ui=await launch(store,'2026-12-21',current);
  await ui.click('Plan next week');
  assert.deepEqual(store,prior);assert.deepEqual(ui.writes,[]);
  return {ui,store,prior};
}
test('Legacy data, counts, unknown fields, blocks and picks survive loading and snapshot restore',async()=>{
  const {ui,store,prior}=await upgrade();
  assert.ok(ui.find('Unpick Draft the opening slide'));
  assert.ok(ui.find('Unpick '+name));assert.ok(ui.find(approve));
  assert.ok(ui.launchButton('2026-12-21').textContent.includes('Dec'));
  await ui.click('Tasks');assert.equal(ui.get('Work total').textContent,'5');
  assert.equal(ui.get('Study total').textContent,'1');
  await ui.click('Time blocks');assert.ok(ui.find('Select Mon, Dec 21 · 14:00–14:45 · Team catch-up · Meeting'));
  assert.deepEqual(store,prior);
  await ui.click('Plan next week');await ui.click('Pick step Write the captions · Career · Publish a portfolio');
  assert.deepEqual(store.config.live.blocks,prior.config.live.blocks);
  assert.deepEqual(store.config.extra,prior.config.extra);assert.deepEqual(store.config.live.otherSettings,prior.config.live.otherSettings);
  assert.equal(store.files[w1],prior.files[w1]);
  for(const [k,v] of Object.entries(prior.config.live.links))assert.equal(store.config.live.links[k],v);
  assert.notDeepEqual(store.files,prior.files);
  const restored=snapshot(prior);
  const old=await launch(restored,'2026-12-21',current);
  await old.click('Plan next week');assert.ok(old.find('Unpick '+name));assert.deepEqual(restored,prior);
});
test('An unconfirmed older pick checks weekly only and a repeated upgrade does not write files',async()=>{
  const {ui,store,prior}=await upgrade();
  await ui.click(approve);await ui.click('Cancel');assert.deepEqual(store,prior);
  const box=ui.get('Complete '+name);box.checked=true;
  await ui.fire(box,'change',{},/Checked this week only/);
  assert.equal(store.files[q],prior.files[q]);assert.deepEqual(store.config,prior.config);
  const fresh=snapshot(store);const again=await launch(fresh,'2026-12-21',current);
  assert.deepEqual(fresh,store);assert.deepEqual(again.writes,[]);
});
test('Explicit legacy confirmation is reversible, affects one copy, and propagates on later carry after relaunch',async()=>{
  const {ui,store,prior}=await upgrade();
  await ui.click(approve);await ui.click('Link this copy');
  assert.ok(sourceRef(store.config.live.links,weekly(store)));
  assert.equal(store.files[w],prior.files[w]);assert.equal(store.files[w1],prior.files[w1]);
  assert.ok(!ui.find(approve));
  await ui.click('Undo');
  // An undo changes the selection, never the saved file format.
  const restored=snapshot(prior);
  restored.config.live.plannerSchema=1;
  assert.deepEqual(store,restored);
  await ui.click(approve);await ui.click('Link this copy');
  const first=sourceRef(store.config.live.links,weekly(store));
  const again=await launch(snapshot(store),'2026-12-28',current);
  await again.click('Plan next week');
  await again.click('Unpick '+name);await again.click('Pick '+name);
  const t=parse(again.store.files[w1]).groups.flatMap(g=>g.tasks).find(x=>x.text===name);
  assert.deepEqual(sourceRef(again.store.config.live.links,t),first);
  const box=again.get('Complete '+name);box.checked=true;await again.fire(box,'change');
  assert.match(again.store.files[q],/\[x\] Choose six prints/);assert.equal(again.store.files[w],prior.files[w]);
});
test('Ambiguous legacy origin never offers confirmation by name',async()=>{
  const store=await legacySample();
  store.files[q]=store.files[q].replace('Write the captions',name);
  const ui=await launch(store,'2026-12-21',current);
  await ui.click('Plan next week');assert.ok(!ui.find(approve));assert.match(ui.root.textContent,/Check copies/);
  const box=ui.get('Complete '+name);box.checked=true;
  await ui.fire(box,'change',{},/Checked this week only/);assert.deepEqual(ui.writes,[w]);
});
test('Unsupported future schema fails closed before registering a writer',async()=>{
  const store=sample();store.config.live.plannerSchema=2;
  const ui=await launch(store,'2026-12-21',current);
  assert.match(ui.notices[0],/Unsupported data format/);assert.deepEqual(ui.writes,[]);assert.deepEqual(ui.commands,{});
});
