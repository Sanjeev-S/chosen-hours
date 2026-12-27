'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {launch}=require('./mock-obsidian.cjs');
const path='Chosen Hours/Quarters/2026-Q4.md';
const goal='Dance Class',tv='Try an online class',studio='Go for in-person class';
const finish='Complete goal '+goal, reopen='Reopen goal '+goal;
const quarter=['## Career','','## Self','','- [ ] '+goal,'  **Vision** Have fun.',
  '  - [x] '+tv,'  - [ ] '+studio,'','## Relationship',''].join('\r\n');
async function open(raw=quarter){
  const ui=await launch({files:{[path]:raw},config:null});
  await ui.click('Quarter');
  return ui;
}

test('Quarter shows one or two open steps without a progress label on the goal card',async()=>{
  const two=quarter.replace('[x]','[ ]');
  const one=two.replace('  - [ ] '+tv+'\r\n','');
  for(const [raw,count] of [[one,1],[two,2]]){
    const ui=await open(raw),card=ui.root.querySelector('.lw-vision');
    assert.equal(card.querySelectorAll('.lw-step').length,count);
    assert.doesNotMatch(card.textContent,/\d+ of \d+ steps?/);
    assert.ok(ui.find('Add step to '+goal,card));
    assert.deepEqual(ui.writes,[]);
  }
});

test('Quarter uses a native flag beside the editable title and defaults to keeping the goal open',async()=>{
  const ui=await open(),button=ui.get(finish);
  assert.equal(button.tag,'button');
  assert.equal(button.type,'button');
  assert.equal(button.iconName,'flag');
  assert.equal(button.title,'Complete goal');
  assert.equal(button.getAttribute('aria-label'),finish);
  assert.equal(button.getAttribute('aria-expanded'),'false');
  assert.equal(button.getAttribute('aria-hidden'),null);
  assert.equal(button.textContent,'');
  assert.equal(button.parentElement.children[1],ui.get('Edit goal '+goal));
  assert.ok(!ui.find('Complete goal'));
  assert.equal(ui.root.querySelector('.lw-goal-actions'),null);
  assert.equal(ui.root.querySelector('.lw-goal').querySelector('input'),null);
  assert.equal(ui.get('Complete step '+studio).type,'checkbox');
  assert.ok(!ui.root.querySelector('.lw-step-count'));
  await ui.click(finish);
  assert.equal(button.getAttribute('aria-expanded'),'true');
  await ui.click(finish);
  assert.equal(ui.root.querySelectorAll('.lw-goal-confirm').length,1);
  assert.match(ui.root.querySelector('.lw-confirm').textContent,/1 unfinished step\?/);
  assert.match(ui.root.querySelector('.lw-confirm').textContent,/Go for in-person class.*stay unchecked/);
  assert.equal(ui.doc.activeElement,ui.get('Keep open'));
  await ui.fire(ui.get('Complete anyway'),'keydown',{key:'Escape'});
  assert.equal(ui.doc.activeElement,button);
  assert.equal(button.getAttribute('aria-expanded'),'false');
  assert.ok(!ui.find('Complete anyway'));
  await ui.click(finish);
  await ui.click('Keep open');
  assert.deepEqual(ui.writes,[]);
  assert.deepEqual(ui.store.files,{[path]:quarter});
});

test('Early completion preserves both step states, supports exact Undo and reopens after reload',async()=>{
  const ui=await open();
  await ui.click(finish);await ui.click('Complete anyway');
  const completed=quarter.replace('[ ] '+goal,'[x] '+goal);
  assert.deepEqual(ui.store.files,{[path]:completed});
  assert.deepEqual(ui.writes,[path]);
  assert.ok(!ui.find('Edit goal '+goal));
  assert.equal(ui.doc.activeElement,ui.get('Undo'));
  const later=await open(completed);
  await later.click('Show completed (2)');
  assert.equal(later.get(reopen).tag,'button');
  assert.equal(later.get(reopen).iconName,'circle-check');
  assert.equal(later.get(reopen).title,'Reopen goal');
  assert.equal(later.get(reopen).getAttribute('aria-label'),reopen);
  assert.ok(!later.root.querySelector('.lw-step-count'));
  assert.ok(later.get('Reopen step '+tv).checked);
  assert.ok(!later.get('Complete step '+studio).checked);
  assert.ok(later.get('Complete step '+studio).disabled);
  await later.click(reopen);
  assert.equal(later.doc.activeElement,later.get(finish));
  assert.deepEqual(later.store.files,{[path]:quarter});
  assert.ok(!later.get('Complete step '+studio).disabled);
  await later.click('Undo');
  assert.deepEqual(later.store.files,{[path]:completed});
  await ui.click('Undo');
  assert.deepEqual(ui.store.files,{[path]:quarter});
});

test('Last step leaves the goal open, and a fully checked goal needs just one click',async()=>{
  const ui=await open(),box=ui.get('Complete step '+studio);
  box.checked=true;await ui.fire(box,'change');
  const all=quarter.replace('[ ] '+studio,'[x] '+studio);
  assert.equal(ui.store.files[path],all);
  assert.ok(!ui.root.querySelector('.lw-step-count'));
  await ui.click(finish);
  assert.equal(ui.store.files[path],all.replace('[ ] '+goal,'[x] '+goal));
  assert.ok(!ui.find('Complete anyway'));
  await ui.click('Undo');
  assert.equal(ui.store.files[path],all);
});

test('A standalone goal completes directly, without changing weekly picking',async()=>{
  const raw=quarter.replace(/  - \[.\] .*\r\n/g,'');
  const ui=await open(raw);
  assert.ok(!ui.root.querySelector('.lw-step-count'));
  await ui.click(finish);
  assert.equal(ui.store.files[path],raw.replace('[ ] '+goal,'[x] '+goal));
  await ui.click('Undo');
  await ui.click('Plan next week');
  assert.ok(ui.find('Pick goal '+goal+' · Self'));
  assert.ok(!ui.find(finish));
  assert.equal(ui.root.querySelector('.lw-goal-symbol'),null);
});

test('Flag on a previously linked goal changes only its checkbox and preserves identical titles, links, steps and settings',async()=>{
  const store=structuredClone(require('./legacy-synthetic.json'));
  const id='1'.repeat(32),stepId='2'.repeat(32);
  const line='- [ ] '+goal+' %%lw-goal:'+id+'%%';
  const existing=quarter.replace('- [ ] '+goal,line)
    .replace(studio,studio+' %%lw-step:'+stepId+'%%')
    .replace('## Career','## Career\r\n- [ ] '+goal);
  store.files[path]=existing;
  const initial=structuredClone(store);
  const ui=await launch(store);
  await ui.click('Quarter');
  assert.deepEqual(ui.writes,[]);
  const self=ui.root.querySelectorAll('.lw-area')[1];
  await ui.click(finish,self);await ui.click('Complete anyway',self);
  const completed=structuredClone(initial);
  completed.files[path]=existing.replace(line,line.replace('[ ]','[x]'));
  assert.deepEqual(store,completed);
  assert.deepEqual(ui.writes,[path]);
  await ui.click('Show completed (2)');
  await ui.click(reopen);
  assert.deepEqual(store,initial);
  await ui.click('Undo');assert.deepEqual(store,completed);
  await ui.click('Undo');assert.deepEqual(store,initial);
});

test('Two unchecked steps require explicit confirmation and a changed quarter invalidates it',async()=>{
  const raw=quarter.replace('[x]','[ ]'),ui=await open(raw);
  await ui.click(finish);
  assert.match(ui.root.querySelector('.lw-confirm').textContent,/2 unfinished steps\?/);
  const changed=raw.replace(studio,'Book a studio');
  ui.store.files[path]=changed;
  await ui.fire(ui.get('Complete anyway'),'click',{},/quarter changed/i);
  assert.equal(ui.store.files[path],changed);
  assert.deepEqual(ui.writes,[]);
  assert.ok(!ui.find('Undo'));
});

test('No action recreates a missing quarter note, discards a draft or submits twice',async()=>{
  const ui=await open();
  await ui.click('Edit goal '+goal);
  ui.get('Self goal').value='Draft name';
  await ui.fire(ui.get(finish),'click',{},/Save or cancel/);
  assert.equal(ui.get('Self goal').value,'Draft name');
  await ui.click('Cancel');
  await ui.click(finish);
  delete ui.store.files[path];
  await ui.fire(ui.get('Complete anyway'),'click',{},/moved or was deleted/);
  assert.deepEqual(ui.store.files,{});
  assert.deepEqual(ui.writes,[]);
  const fresh=await open();
  await fresh.click(finish);
  const confirm=fresh.get('Complete anyway');
  confirm.dispatch('click');confirm.dispatch('click');
  await new Promise(resolve=>setImmediate(resolve));
  await fresh.view.pending;
  assert.deepEqual(fresh.writes,[path]);
  assert.equal(fresh.view.log.length,1);
});
