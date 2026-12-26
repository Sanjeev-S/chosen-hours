'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {launch,sample}=require('./mock-obsidian.cjs');

const rows=ui=>ui.root.querySelectorAll('.lw-week-item');
const key=(ui,key,options={})=>ui.fire(ui.doc.activeElement,'keydown',{key,...options});

test('Ribbon and commands open directly without creating or changing a launcher note',async()=>{
  for(const files of [{},{'Start here.md':'A personal note'}]){
    const ui=await launch({files:structuredClone(files),config:null});
    await ui.commands['all-weeks']();
    await ui.click('Open 2026-W53');
    await ui.commands.open();
    assert.equal(ui.view.src,'Weeks/2026-W52.md');
    await ui.click('Quarter');
    await ui.ribbon['Open this week']();
    assert.equal(ui.view.tab,'week');
    assert.deepEqual(ui.store,{files,config:null});
    assert.deepEqual(ui.writes,[]);
  }
});

test('Two years of weeks have one focused stop, newest first, with bounded keyboard movement',async()=>{
  const files={},raw=sample().files['Chosen Hours/Weeks/2026-W52.md'];
  for(const year of [2025,2026])for(let week=1;week<=53;week++)
    files['Chosen Hours/Weeks/'+year+'-W'+String(week).padStart(2,'0')+'.md']=raw;
  files['Weeks/2024-W01.md']=raw;
  const ui=await launch({files,config:null},'2025-06-16');
  await ui.click('All weeks');
  const list=ui.root.querySelector('.lw-week-list'),items=rows(ui);
  assert.equal(items.length,105); // 2025 has no W53. Ignore unrelated folders too.
  assert.equal(items[0],ui.get('Open 2026-W53'));
  assert.equal(items.at(-1),ui.get('Open 2025-W01'));
  const active=ui.get('Open 2025-W25');
  assert.equal(ui.doc.activeElement,active);
  assert.match(active.getAttribute('aria-description'),/Jun.*2025.*This week/);
  assert.equal(ui.get('All weeks').getAttribute('aria-expanded'),'true');
  assert.equal(items.filter(r=>r.tabIndex===0).length,1);
  list.clientHeight=200;
  for(const row of items)row.offsetHeight=40;
  for(const [name,expected] of [['Home',0],['ArrowUp',0],['ArrowDown',1],['PageDown',6],
    ['PageUp',1],['End',104],['ArrowDown',104],['ArrowUp',103]]){
    const event=await key(ui,name);
    assert.ok(event.defaultPrevented);
    assert.equal(ui.doc.activeElement,items[expected]);
    assert.equal(items.filter(r=>r.tabIndex===0).length,1);
    assert.equal(items[expected].tabIndex,0);
  }
  assert.ok(!(await key(ui,'Home',{metaKey:true})).defaultPrevented);
  assert.ok(!(await key(ui,'Tab')).defaultPrevented);
  assert.equal(active.getAttribute('aria-current'),'true');
  assert.equal(ui.view.src,'Weeks/2025-W25.md');
  await key(ui,'Escape');
  assert.equal(ui.doc.activeElement,ui.get('All weeks'));
  assert.equal(ui.get('All weeks').getAttribute('aria-expanded'),'false');
  assert.equal(rows(ui).length,0);
  assert.deepEqual(ui.writes,[]);
});

test('Date jump waits for Go or Enter, handles ISO boundaries and browses without creating notes',async()=>{
  const ui=await launch({files:{},config:null});
  await ui.commands['all-weeks']();
  assert.equal(rows(ui).length,3);
  const date=ui.get('Jump to a date');
  date.focus();
  for(const invalid of ['','0100-01-01','2027-02-29']){
    date.value=invalid;
    await ui.click('Go');
    assert.ok(ui.view.browse);
  }
  date.value='2027-01-03';
  await ui.fire(date,'change');
  assert.equal(ui.view.src,'Weeks/2026-W52.md');
  await key(ui,'Enter');
  assert.equal(ui.view.src,'Weeks/2026-W53.md');
  assert.equal(ui.doc.activeElement,ui.root.querySelector('.lw-date'));
  await ui.click('All weeks');
  ui.get('Jump to a date').value='2024-02-29';
  await ui.click('Go');
  assert.equal(ui.view.src,'Weeks/2024-W09.md');
  await ui.click('All weeks');
  assert.equal(ui.doc.activeElement,ui.get('Open 2024-W09'));
  assert.match(ui.doc.activeElement.textContent,/Empty/);
  assert.equal(ui.get('Open 2026-W52').getAttribute('aria-current'),'false');
  await ui.click('Open 2026-W52');
  assert.equal(ui.view.src,'Weeks/2026-W52.md');
  assert.equal(ui.doc.activeElement,ui.root.querySelector('.lw-date'));
  assert.deepEqual(ui.writes,[]);
  assert.deepEqual(ui.store,{files:{},config:null});
});

test('Dismissing the browser returns to its opener and preserves an unsaved time-grid range',async()=>{
  const ui=await launch(),before=structuredClone(ui.store);
  await ui.click('Time blocks');
  await ui.fire(ui.root.querySelector('.lwb-hours-toggle'),'click');
  const start=ui.get('Display start');
  start.value='07:15';
  const title=ui.root.querySelector('.lw-date');
  await ui.fire(title,'click');
  await ui.click('Close weeks');
  assert.equal(ui.doc.activeElement,title);
  assert.equal(ui.view.tab,'blocks');
  assert.equal(ui.get('Display start'),start);
  assert.equal(start.value,'07:15');
  assert.deepEqual(ui.store,before);
  assert.deepEqual(ui.writes,[]);
});
