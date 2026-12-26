'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {launch,sample}=require('./mock-obsidian.cjs');
const path='Chosen Hours/Weeks/2026-W52.md';
const names=['Draft the opening slide','Return the library books','Review the outline'];
const ctrl={key:'z',ctrlKey:true},cmd={key:'z',metaKey:true};

async function check(ui,name){
  const box=ui.get('Complete '+name);
  box.checked=true;
  await ui.fire(box,'change');
}
async function saved(count=2,mac=true){
  const ui=await launch(sample(),'2026-12-21',undefined,mac);
  for(const name of names.slice(0,count))await check(ui,name);
  assert.equal(ui.view.log.length,count);
  return ui;
}
const key=(ui,options,target=ui.get('Tasks'))=>target.dispatch('keydown',options);
async function drain(ui){
  await ui.view.pending;
  await new Promise(resolve=>setImmediate(resolve));
}

test('Rapid Ctrl-Z, Cmd-Z and key repeat reserve distinct actions during a slow write',async()=>{
  const ui=await saved(3),original=ui.app.vault.process;
  let release,started;
  const gate=new Promise(resolve=>{release=resolve;});
  const writing=new Promise(resolve=>{started=resolve;});
  ui.app.vault.process=async(f,fn)=>{started();await gate;return original(f,fn);};
  assert.ok(key(ui,ctrl).defaultPrevented);
  await writing;
  assert.ok(key(ui,cmd).defaultPrevented);
  assert.ok(key(ui,{...cmd,repeat:true}).defaultPrevented);
  key(ui,ctrl); // An extra request cannot reserve future work.
  release();
  await drain(ui);
  assert.deepEqual(ui.store,sample());
  assert.equal(ui.writes.length,6);
  assert.equal(ui.view.log.length,0);
  assert.ok(!ui.find('Undo'));
  assert.ok(!key(ui,cmd).defaultPrevented);
  await check(ui,names[0]);
  assert.equal(ui.view.log.length,1);
  assert.deepEqual(ui.notices,[]);
});

test('View scope handles both Mac shortcuts once, including body focus after a redraw',async()=>{
  const ui=await saved(3),parent=[];
  for(const mod of ['Mod','Ctrl'])ui.app.scope.register([mod],'Z',()=>{parent.push(mod);return false;});
  await ui.fire(ui.get('Quarter'),'keydown',cmd);
  assert.equal(ui.view.log.length,2);
  assert.ok(key(ui,ctrl,ui.doc.body).defaultPrevented);
  await drain(ui);
  assert.equal(ui.view.log.length,1);
  assert.deepEqual(parent,[]);
  // The DOM fallback still works if no scope handler runs.
  ui.view.scope.handle=()=>undefined;
  await ui.fire(ui.get('Tasks'),'keydown',cmd);
  assert.deepEqual(ui.store,sample());
});

test('On a non-Apple desktop Mod resolves to Ctrl-Z. Redo shortcuts pass through',async()=>{
  const ui=await saved(2,false);
  assert.match(ui.get('Undo').title,/Ctrl\+Z/);
  assert.doesNotMatch(ui.get('Undo').title,/⌘/);
  assert.ok(!key(ui,cmd).defaultPrevented);
  await ui.fire(ui.get('Tasks'),'keydown',ctrl);
  assert.equal(ui.view.log.length,1);
  for(const event of [{...ctrl,shiftKey:true},{key:'y',ctrlKey:true}]){
    assert.ok(!key(ui,event).defaultPrevented);
  }
  await drain(ui);
  assert.equal(ui.view.log.length,1);
  await ui.click('Undo');
  assert.deepEqual(ui.store,sample());
});

test('Native field undo, composition, other panes and open editors keep their shortcuts',async()=>{
  const ui=await saved(),before=structuredClone(ui.store);
  for(const options of [{...ctrl,shiftKey:true},{...cmd,altKey:true},{...ctrl,isComposing:true},
    {...cmd,ctrlKey:true},{key:'z'}])assert.ok(!key(ui,options).defaultPrevented);
  for(const tag of ['textarea','select','div']){
    const target=ui.doc.createElement(tag);
    target.isContentEditable=tag==='div';
    ui.view.root.appendChild(target);
    assert.ok(!key(ui,cmd,target).defaultPrevented);
    target.remove();
  }
  assert.ok(!key(ui,ctrl,ui.get('Mon Work count')).defaultPrevented);
  ui.app.workspace.activeLeaf={view:{}};
  assert.ok(!key(ui,cmd,ui.doc.body).defaultPrevented);
  assert.ok(!key(ui,ctrl).defaultPrevented);
  ui.app.workspace.activeLeaf={view:ui.view};
  await ui.click('Edit Review the outline');
  const input=ui.get('Edit task');
  input.value='Unsaved wording';
  assert.ok(!key(ui,cmd,input).defaultPrevented);
  assert.ok(!key(ui,ctrl).defaultPrevented);
  await drain(ui);
  assert.equal(input.value,'Unsaved wording');
  assert.deepEqual(ui.store,before);
  assert.equal(ui.view.log.length,2);
});

test('Successive shortcuts restore a time block, a linked check and the original pick across tabs',async()=>{
  const ui=await launch();
  await ui.click('Plan next week');
  await ui.click('Pick step Choose six prints · Career · Publish a portfolio');
  const picked=structuredClone(ui.store);
  await check(ui,'Choose six prints');
  const completed=structuredClone(ui.store);
  await ui.click('Time blocks');
  await ui.click('Select Mon, Dec 21 · 09:00–10:30 · Focus · Deep work · Repeats weekly');
  await ui.click('Skip this date');
  await ui.click('Quarter');
  await ui.fire(ui.get('Quarter'),'keydown',ctrl);
  assert.deepEqual(ui.store,completed);
  await ui.fire(ui.get('Tasks'),'keydown',cmd);
  assert.deepEqual(ui.store,picked);
  await ui.fire(ui.get('Tasks'),'keydown',ctrl);
  assert.deepEqual(ui.store.files,sample().files);
  assert.deepEqual(ui.store.config.live.links,{});
  assert.equal(ui.view.log.length,0);
});

test('A conflict cancels the burst without losing history or overwriting another edit',async()=>{
  const ui=await saved(),own=ui.store.files[path];
  ui.store.files[path]+='\nConcurrent edit\n';
  const external=structuredClone(ui.store);
  key(ui,ctrl);key(ui,cmd);
  await drain(ui);
  assert.equal(ui.notices.length,1);
  assert.match(ui.notices.shift(),/Undo would overwrite/);
  assert.deepEqual(ui.store,external);
  assert.equal(ui.view.log.length,2);
  ui.store.files[path]=own;
  key(ui,cmd);key(ui,ctrl);
  await drain(ui);
  assert.deepEqual(ui.store,sample());
});

test('A newer action queued before Undo stays intact and is never substituted for an older target',async()=>{
  const ui=await saved();
  const newer=ui.view.edit('Weeks/2026-W52.md',{kind:'addGroup',name:'Newer action'});
  key(ui,cmd);key(ui,ctrl);
  await newer;
  await drain(ui);
  assert.equal(ui.notices.length,1);
  assert.match(ui.notices[0],/later action/);
  assert.equal(ui.view.log.length,3);
  assert.match(ui.store.files[path],/### Newer action/);
  assert.equal(ui.writes.length,3);
});

test('Closing the view cancels pending requests and releases its shortcuts',async()=>{
  const ui=await saved(),before=structuredClone(ui.store);
  key(ui,cmd);key(ui,ctrl);
  await ui.view.onClose();
  await drain(ui);
  assert.deepEqual(ui.store,before);
  assert.equal(ui.view.scope.handlers.length,0);
  assert.deepEqual(ui.notices,[]);
});
