'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {launch,sample}=require('./mock-obsidian.cjs');
const grid=require('../src/block-grid');

const hours=ui=>ui.root.querySelectorAll('.lwg-hour').map(n=>n.textContent);
const endpoints=ui=>[hours(ui)[0],hours(ui).at(-1)];
const submit=(ui,label)=>ui.fire(ui.get(label).closest('form'),'submit');
const openRange=ui=>ui.fire(ui.root.querySelector('.lwb-hours-toggle'),'click');
async function setRange(ui,from,until){
  await openRange(ui);
  ui.get('Display start').value=from;
  ui.get('Display end').value=until;
  await submit(ui,'Display start');
}

test('Saved display hours survive navigation and reload without changing a picked step or blocks',async()=>{
  const ui=await launch();
  const step='Choose six prints · Career · Publish a portfolio';
  await ui.click('Plan next week');
  await ui.click('Pick step '+step);
  const before=structuredClone(ui.store);
  const writes=ui.writes.slice();
  await ui.click('Time blocks');
  assert.deepEqual(endpoints(ui),['05:00','21:00']);
  await setRange(ui,'05:30','22:15');
  assert.deepEqual(endpoints(ui),['05:30','22:15']);
  assert.equal(hours(ui)[1],'06:00');
  assert.deepEqual(ui.writes,writes);
  before.config.live.displayHours={start:330,end:1335};
  assert.deepEqual(ui.store,before);
  await ui.click('Following week');
  assert.deepEqual(endpoints(ui),['05:30','22:15']);
  const reopened=await launch(structuredClone(ui.store));
  await reopened.click('Time blocks');
  assert.deepEqual(endpoints(reopened),['05:30','22:15']);
  await reopened.click('Plan next week');
  assert.ok(reopened.find('Unpick step '+step));
  assert.deepEqual(reopened.store,before);
  assert.deepEqual(reopened.writes,[]);
});

test('Full-day preview is temporary. Saving a full day and resetting are separate preferences',async()=>{
  const ui=await launch(),before=structuredClone(ui.store);
  await ui.click('Time blocks');
  await ui.click('Show 24 h');
  assert.deepEqual(endpoints(ui),['00:00','24:00']);
  assert.equal(hours(ui).length,25);
  await ui.click('Back to saved hours');
  assert.deepEqual(endpoints(ui),['05:00','21:00']);
  await openRange(ui);
  await ui.click('All 24 hours');
  await ui.click('Cancel');
  assert.deepEqual(ui.store,before);
  await openRange(ui);
  await ui.click('All 24 hours');
  await submit(ui,'Display end');
  assert.deepEqual(ui.store.config.live.displayHours,{start:0,end:1440});
  const reopened=await launch(structuredClone(ui.store));
  await reopened.click('Time blocks');
  assert.deepEqual(endpoints(reopened),['00:00','24:00']);
  await openRange(reopened);
  await reopened.click('Reset');
  await submit(reopened,'Display start');
  assert.deepEqual(endpoints(reopened),['05:00','21:00']);
  assert.deepEqual(reopened.store.config.live.blocks,before.config.live.blocks);
});

test('Clipping preserves the complete block, valid free space, the daily agenda and bulk selection',async()=>{
  const store=sample();
  store.config.live.displayHours={start:420,end:1200};
  const ui=await launch(store),before=structuredClone(store);
  await ui.click('Time blocks');
  assert.deepEqual(endpoints(ui),['07:00','20:00']);
  const early='Mon, Dec 21 · 06:45–07:45 · Studio practice · Deep work';
  const late='Wed, Dec 23 · 19:15–20:30 · Photo club · General';
  assert.equal(parseFloat(ui.get('Select '+early).style.top),0);
  const tile=ui.get('Select '+late);
  assert.ok(Math.abs(parseFloat(tile.style.top)+parseFloat(tile.style.height)-100)<1e-6);
  assert.ok(ui.find('Add block on Mon, Dec 21 · 07:45–08:45'));
  await ui.click('Select '+early);
  assert.equal(ui.get('Start').value,'06:45');
  assert.equal(ui.get('End').value,'07:45');
  await ui.click('Cancel');
  assert.deepEqual(store,before);
  await setRange(ui,'08:00','18:00');
  assert.ok(!ui.find('Select '+early)&&!ui.find('Select '+late));
  await ui.click('2 outside · Show 24 h');
  assert.ok(ui.find('Select '+early)&&ui.find('Select '+late));
  await ui.click('Back to saved hours');
  await ui.click('Day');
  assert.ok(ui.find('Edit 06:45 Studio practice'));
  await ui.click('Week');
  await ui.click('Set defaults');
  assert.ok(ui.find('Repeat '+early)&&ui.find('Repeat '+late));
  await ui.click('Cancel');
  assert.deepEqual(endpoints(ui),['08:00','18:00']);
  assert.deepEqual(store.config.live.blocks,before.config.live.blocks);
  assert.deepEqual(ui.writes,[]);
});

test('The first and last quarter hours are usable, including a 24:00 end and Undo',async()=>{
  const ui=await launch({files:{},config:null});
  await ui.click('Time blocks');
  await ui.click('Show 24 h');
  await ui.click('Add block on Mon, Dec 21 · 00:00–01:00');
  assert.equal(ui.get('Start').value,'00:00');
  ui.get('End').value='00:15';
  await submit(ui,'Start');
  await ui.click('+ Add block');
  ui.get('Start').value='23:45';
  ui.get('End').value='00:00';
  await submit(ui,'End');
  assert.ok(ui.find('Select Mon, Dec 21 · 23:45–24:00 · Focus · Deep work'));
  const day=()=>ui.store.config.live.blocks.dates['2026-12-21'].items;
  assert.deepEqual(day().map(b=>[b.start,b.end]),[[0,15],[1425,1440]]);
  await setRange(ui,'08:30','17:30');
  await ui.click('Undo');
  assert.deepEqual(day().map(b=>[b.start,b.end]),[[0,15]]);
  assert.deepEqual(endpoints(ui),['08:30','17:30']);
  assert.deepEqual(grid.selectRange(0,1440,1439),[1425,1440]);
  assert.deepEqual(grid.selectRange(0,1440,0,15),[0,15]);
});

test('Add uses the displayed hours first and can still find a slot on a busy day',async()=>{
  const ui=await launch();
  await ui.click('Time blocks');
  await setRange(ui,'08:30','10:30');
  await ui.click('+ Add block');
  assert.equal(ui.get('Start').value,'08:30');
  assert.equal(ui.get('End').value,'09:00');
  await ui.click('Cancel');
  await setRange(ui,'09:00','10:30');
  await ui.click('+ Add block');
  assert.equal(ui.get('Start').value,'00:00');
  await ui.click('Cancel');
});

test('Bad ranges, cancelled edits and conflicting data never overwrite a saved calendar',async()=>{
  const store=sample();
  store.config.live.displayHours={start:-1,end:1550};
  const ui=await launch(store),before=structuredClone(store);
  await ui.click('Time blocks');
  assert.deepEqual(endpoints(ui),['05:00','21:00']);
  await setRange(ui,'20:15','06:30');
  assert.match(ui.root.querySelector('.lwb-error').textContent,/after the start/);
  await ui.press('Display end','Escape');
  assert.deepEqual(store,before);
  await openRange(ui);
  ui.get('Display start').value='07:00';
  store.config.live.concurrent='keep this change';
  const expected=structuredClone(store);
  await submit(ui,'Display start');
  assert.match(ui.root.querySelector('.lwb-error').textContent,/changed outside this view/);
  assert.deepEqual(store,expected);
  assert.deepEqual(ui.writes,[]);
});
