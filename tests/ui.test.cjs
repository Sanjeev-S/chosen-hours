'use strict';
// Uses only memory, Node's standard library and synthetic notes. No Obsidian process.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {launch,sample}=require('./mock-obsidian.cjs');
const {parse}=require('../src/week-model.js');
const {sourceRef}=require('../src/carry-model.js');
const BASE='Chosen Hours/Weeks/2026-W52.md',NEXT='Chosen Hours/Weeks/2026-W53.md',Q4='Chosen Hours/Quarters/2026-Q4.md';
const title='Publish a portfolio',step='Choose six prints',workshop='Teach a photo workshop';
const pick='Pick step '+step+' · Career · '+title;
const rawTasks=(ui,file=NEXT)=>parse(ui.store.files[file]).groups.flatMap(g=>g.tasks);
const submit=(ui,field)=>ui.fire(ui.get(field).closest('form'),'submit');
const hiddenHeadings=ui=>{
  assert.equal(ui.root.querySelectorAll('.lw-column-heading').filter(n=>n.textContent.trim()==='Priorities').length,0);
  assert.ok(!ui.root.all().some(n=>n.textContent.trim()==='Priorities'));
};

test('Tasks keeps group +, Enter to add, completion, counts and Undo without global Add task, board or completion summary',async()=>{
  const ui=await launch();
  assert.ok(ui.find('+ Add category'));
  assert.ok(!ui.find('+ Add task'));
  assert.ok(!ui.root.querySelector('.lw-quarter'));
  assert.doesNotMatch(ui.root.textContent,/\d+ of \d+ done/i);
  assert.equal(ui.get('Work total').textContent,'5');
  assert.equal(ui.get('Study total').textContent,'1');
  const cell=ui.get('Sun Study count');
  cell.value='2';await ui.fire(cell,'change');
  assert.equal(ui.get('Study total').textContent,'3');
  await ui.click('Undo');
  assert.equal(ui.get('Study total').textContent,'1');
  const toggle=ui.get('Complete Reserve the projector');
  assert.equal(toggle.checked,true);toggle.checked=false;
  await ui.fire(toggle,'change');
  assert.equal(rawTasks(ui,BASE).find(t=>t.text==='Reserve the projector').done,false);
  await ui.click('Undo');
  assert.equal(ui.get('Complete Reserve the projector').checked,true);
  for(const name of [workshop,'Learning','Other']){
    await ui.click('Add task to '+name);
    await ui.press('Weekly task','Enter','New '+name);
    await ui.press('Weekly task','Escape');
    assert.ok(ui.find('Edit New '+name,ui.group(name)));
  }
  await ui.click('+ Add category');
  await ui.press('Category name','Enter','Garden');
  await ui.press('Weekly task','Escape');
  assert.equal(ui.root.querySelector('.lw-group').dataset.name,'Garden');
  assert.ok(ui.group('Other'));
});

test('Mock view scope handles Cmd-K, preserves a second link, cancels outside clicks and releases the binding',async()=>{
  const ui=await launch();
  const before=ui.store.files[BASE],cmdK={key:'k',metaKey:true};
  await ui.click('Edit Draft the opening slide');
  const input=ui.get('Edit task');
  assert.ok(input.closest('.lw-task').classList.contains('lw-editing'));
  assert.ok(!ui.find('Category'));
  input.setSelectionRange(10,17);
  assert.equal(input.value.slice(10,17),'opening');
  assert.equal((await ui.fire(input,'keydown',cmdK)).defaultPrevented,true);
  assert.deepEqual(ui.globalKeys,[]);
  assert.equal(ui.doc.activeElement,ui.get('Link URL'));
  ui.get('Link URL').value='https://example.org/tickets/72';
  await ui.click('Insert link');
  assert.equal(input.value,'Draft the [opening](https://example.org/tickets/72) slide');
  assert.equal(ui.store.files[BASE],before);
  await submit(ui,'Edit task');
  const changed=ui.store.files[BASE];
  assert.match(changed,/Draft the \[opening\]\(https:\/\/example.org\/tickets\/72\) slide/);
  assert.ok(!ui.view.scope.handlers.some(h=>h.key==='K'));
  await ui.fire(ui.get('Tasks'),'keydown',cmdK);
  assert.deepEqual(ui.globalKeys,['editor:insert-link']);
  await ui.click('Edit Review the outline');
  const linked=ui.get('Edit task');
  linked.setSelectionRange(0,6);await ui.fire(linked,'keydown',cmdK);
  ui.get('Link URL').value='https://example.org/issue';
  await ui.click('Insert link');
  assert.equal(linked.value,'[Review](https://example.org/issue) the [[Workshop outline|outline]]');
  await ui.fire(ui.root,'click');
  assert.ok(!ui.find('Edit task'));
  assert.ok(!ui.root.querySelector('.lw-editing'));
  assert.equal(ui.store.files[BASE],changed);
  await ui.click('Undo');
  assert.equal(ui.store.files[BASE],before);
  const link=ui.get('Edit Compare two lenses').closest('.lw-task').querySelector('a');
  assert.equal(link.href,'https://example.org/tickets/42');
  assert.equal((await ui.fire(link,'click',{metaKey:true})).defaultPrevented,undefined);
  assert.ok(!ui.find('Edit task'));
  await ui.fire(link,'click');
  assert.ok(!ui.find('Edit task'));
  await ui.click('Edit Compare two lenses');
  assert.equal(ui.get('Edit task').value,'[Compare two lenses](https://example.org/tickets/42)');
  ui.get('Edit task').value='Discard me';
  await ui.click('Time blocks');
  assert.equal(ui.store.files[BASE],before);
  assert.ok(!ui.find('Edit task'));
});

test('Ordinary link clicks navigate independently of task editing and completion',async()=>{
  const ui=await launch(),before=structuredClone(ui.store);
  const lighting=ui.get('Edit Finish the lighting exercise');
  const web=lighting.closest('.lw-task').querySelector('a');
  assert.equal(web.href,'https://example.org/exercises/light');
  assert.equal(web.target,'_blank');
  assert.equal(web.rel,'noopener noreferrer');
  const click=await ui.fire(web,'click',{detail:1});
  assert.ok(!click.defaultPrevented);
  assert.ok(!ui.find('Edit task'));
  assert.deepEqual(ui.links,[]);
  const review=ui.get('Edit Review the outline');
  const wiki=review.closest('.lw-task').querySelector('a');
  assert.equal(wiki.textContent,'outline');
  assert.ok((await ui.fire(wiki,'click',{detail:1})).defaultPrevented);
  await ui.fire(wiki,'click',{ctrlKey:true});
  assert.deepEqual(ui.links,[['Workshop outline',BASE,false],['Workshop outline',BASE,true]]);
  assert.ok(!ui.find('Edit task'));
  await ui.fire(lighting,'click');
  assert.equal(ui.get('Edit task').value,'Finish the [lighting exercise](https://example.org/exercises/light)');
  await ui.fire(wiki,'click'); // Outside click cancels the draft and still opens the link.
  assert.ok(!ui.find('Edit task'));
  assert.deepEqual(ui.links.at(-1),['Workshop outline',BASE,false]);
  await ui.fire(review,'keydown',{key:'Enter'});
  assert.equal(ui.get('Edit task').value,'Review the [[Workshop outline|outline]]');
  await ui.press('Edit task','Escape');
  assert.deepEqual(ui.store,before);
  assert.deepEqual(ui.writes,[]);
});

test('Link-only rows use blank space for editing and keep every link independent',async()=>{
  const store=sample(),raw='[[Workshop outline|Brief]] [Web](https://example.org)';
  store.files[BASE]=store.files[BASE].replace('Return the library books',raw);
  const ui=await launch(store),before=structuredClone(store);
  const target=ui.get('Edit Brief Web'),row=target.closest('.lw-task');
  assert.equal(target.textContent,'');
  assert.equal(target.tabIndex,0);
  assert.equal(target.getAttribute('role'),'button');
  assert.equal(row.querySelectorAll('button').some(b=>b.textContent==='Edit'),false);
  const [wiki,web]=row.querySelectorAll('a');
  assert.equal(target.contains(wiki)||target.contains(web),false);
  await ui.fire(wiki,'click');
  assert.deepEqual(ui.links,[['Workshop outline',BASE,false]]);
  assert.ok(!(await ui.fire(web,'click')).defaultPrevented);
  assert.ok(!ui.find('Edit task'));
  await ui.fire(row.querySelector('.lw-wording'),'click');
  assert.equal(ui.get('Edit task').value,raw);
  await ui.press('Edit task','Escape');
  for(const key of ['Enter',' ']){
    target.focus();
    assert.ok((await ui.fire(target,'keydown',{key})).defaultPrevented);
    assert.equal(ui.doc.activeElement,ui.get('Edit task'));
    assert.equal(ui.get('Edit task').value,raw);
    await ui.press('Edit task','Escape');
  }
  assert.deepEqual(ui.store,before);
  assert.deepEqual(ui.writes,[]);
});

test('Plan groups stay intact, Add priority works, count and repeated Priorities are absent',async()=>{
  const ui=await launch();
  await ui.click('Plan next week');
  assert.ok(ui.root.querySelector('.lw-quarter'));
  assert.equal(ui.root.querySelectorAll('.lw-area').length,3);
  assert.doesNotMatch(ui.root.textContent,/Choose a theme|Compare two routes|Quarter steps/);
  const summary=ui.root.querySelector('.lw-heading').children[0];
  assert.equal(summary.textContent.trim(),'Next week');
  hiddenHeadings(ui);
  for(const name of [workshop,'Learning','Other']){
    assert.ok(ui.group(name).querySelector('.lw-priorities'));
    assert.ok(ui.group(name).querySelector('.lw-open'));
  }
  await ui.click('+ Add priority',ui.group('Other'));
  await ui.press('Task for next week','Enter','Replace a light bulb');
  await ui.press('Task for next week','Escape');
  assert.ok(ui.find('Complete Replace a light bulb',ui.group('Other')));
  assert.ok(ui.find('Complete Confirm the room',ui.group(workshop)));
  assert.ok(!ui.find('Unpick Confirm the room'));
  assert.equal(ui.root.querySelector('.lw-heading').children[0].textContent.trim(),'Next week');
  hiddenHeadings(ui);
});

test('Quarter badge and planning subtitle are absent, while source identity and reversible picks persist',async()=>{
  const ui=await launch();
  await ui.click('Plan next week');
  assert.equal(ui.group(title),undefined);
  await ui.click(pick);
  await ui.click('Pick step Write the captions · Career · '+title);
  assert.equal(ui.root.querySelectorAll('.lw-group').filter(g=>g.dataset.name===title).length,1);
  assert.equal(ui.get('Edit '+step,ui.group(title)).textContent,step);
  assert.ok(!ui.group(title).querySelector('.lw-context'));
  assert.equal(ui.root.querySelector('.lw-heading').children[0].textContent.trim(),'Next week');
  const picked=rawTasks(ui).find(t=>t.text===step);
  assert.ok(picked.pickId);
  assert.equal(picked.done,false);
  const snapshot=structuredClone(ui.store);
  await ui.click('Quarter');
  assert.ok(!ui.root.querySelector('.lw-picked-week'));
  assert.doesNotMatch(ui.root.textContent,/Picked\s*·/i);
  assert.equal(ui.get('Complete step '+step).checked,false);
  assert.deepEqual(ui.store,snapshot);
  const reopened=await launch(snapshot);
  await reopened.click('Plan next week');
  await reopened.click('Unpick step '+step+' · Career · '+title);
  assert.ok(reopened.find(pick));
  assert.ok(!reopened.find('Complete '+step));
  assert.ok(reopened.find('Complete Write the captions'));
  assert.equal(reopened.store.files[Q4],ui.store.files[Q4]);
  await reopened.click('Undo');
  assert.deepEqual(reopened.store,ui.store);
});

test('Tasks omits the picked source subtitle and retains linked completion and Undo on reload',async()=>{
  const plan=await launch();
  await plan.click('Plan next week');
  await plan.click(pick);
  const before=structuredClone(plan.store);
  const ui=await launch(structuredClone(before),'2026-12-28');
  const box=ui.get('Complete '+step,ui.group(title));
  const row=box.closest('.lw-task');
  assert.equal(row.querySelector('.lw-wording').textContent,step);
  assert.doesNotMatch(row.textContent,/Career|Publish a portfolio/);
  const ref=sourceRef(ui.store.config.live.links,rawTasks(ui).find(t=>t.text===step));
  assert.equal('Chosen Hours/'+ref.path,Q4);
  box.checked=true;await ui.fire(box,'change');
  assert.ok(ui.store.files[Q4].includes('[x] '+step+' %%lw-step:'+ref.id+'%%'));
  assert.deepEqual(ui.store.config,before.config);
  await ui.click('Undo');
  assert.deepEqual(ui.store,before);
});

test('Grouped, individual and all-week picks protect manual priorities, links and previous notes',async()=>{
  const ui=await launch(),before=ui.store.files[BASE];
  await ui.click('Plan next week');
  await ui.click('Pick all in '+workshop);
  assert.equal(rawTasks(ui).length,4);
  const internal=ui.get('Edit Review the outline').closest('.lw-task').querySelector('a');
  await ui.fire(internal,'click',{metaKey:true});
  assert.deepEqual(ui.links,[['Workshop outline',NEXT,true]]);
  await ui.click('Tasks');
  await ui.click('Plan next week');
  await ui.click('Unpick Review the outline');
  assert.ok(ui.find('Pick Review the outline'));
  await ui.click('Pick Review the outline');
  await ui.click('Pick all open tasks');
  assert.equal(rawTasks(ui).length,7);
  assert.equal(rawTasks(ui).filter(t=>t.pickId).length,5);
  assert.equal(ui.store.files[BASE],before);
  assert.ok(!ui.find('Complete Reserve the projector'));
  assert.ok(!ui.find('Unpick Confirm the room'));
  assert.ok(!ui.find('Unpick Book a studio session'));
  assert.ok(ui.find(pick));
  hiddenHeadings(ui);
  await ui.click('Undo');
  assert.equal(rawTasks(ui).length,4);
  assert.ok(ui.find('Pick all open tasks'));
});

test('Tasks Pick all and expanded prior-week picker remain available pending a separate UX choice',async()=>{
  const ui=await launch(sample(),'2026-12-28');
  const before=ui.store.files[NEXT];
  assert.equal(ui.view.showPrior,false);
  await ui.click('Pick all open tasks');
  assert.equal(ui.view.showPrior,true);
  assert.equal(rawTasks(ui).length,7);
  assert.ok(ui.root.querySelector('.lw-pairs'));
  assert.ok(ui.find('Unpick Review the outline'));
  assert.ok(!ui.root.querySelector('.lw-quarter'));
  await ui.fire(ui.root.querySelector('.lw-picker'),'click');
  assert.ok(!ui.root.querySelector('.lw-pairs'));
  assert.ok(ui.find('Complete Review the outline'));
  await ui.click('Undo');
  assert.equal(ui.store.files[NEXT],before);
  assert.ok(ui.find('Pick all open tasks'));
});

test('Grid styling has no weekend tint. Seven lanes, today marker and out-of-hours blocks remain',async()=>{
  const css=fs.readFileSync(path.join(__dirname,'../src/block-grid.css'),'utf8');
  assert.doesNotMatch(css,/\.lwg-weekend|\.lwg-lane:nth-/);
  assert.match(css,/\.lwg-head\[aria-current="date"\] \.lwg-number/);
  for(const [today,idx] of [['2026-12-23',2],['2026-12-26',5],['2026-12-27',6]]){
    const ui=await launch(sample(),today);
    await ui.click('Time blocks');
    assert.equal(ui.root.querySelector('.lwg-grid').style['--lwg-count'],'16');
    assert.equal(ui.root.querySelectorAll('.lwg-lane').length,7);
    const heads=ui.root.querySelectorAll('.lwg-head');
    assert.equal(heads.length,7);
    assert.equal(heads.filter(h=>h.attrs['aria-current']==='date').length,1);
    assert.equal(heads[idx].attrs['aria-current'],'date');
    const hours=ui.root.querySelectorAll('.lwg-hour').map(h=>h.textContent);
    assert.equal(hours[0],'05:00');assert.equal(hours.at(-1),'21:00');
    assert.ok(ui.find('Select Mon, Dec 21 · 06:45–07:45 · Studio practice · Deep work'));
    assert.ok(ui.find('Select Wed, Dec 23 · 19:15–20:30 · Photo club · General'));
    await ui.click('Select Mon, Dec 21 · 14:00–14:45 · Team catch-up · Meeting');
    assert.equal(ui.get('Type').value,'2');
    await ui.click('Cancel');
    await ui.click('Set defaults');
    assert.equal(ui.root.querySelectorAll('.lwg-lane').length,7);
    assert.ok(ui.find('Choose repeating blocks'));
    await ui.click('Cancel');
    assert.deepEqual(ui.store,sample());
  }
});

test('Custom weekend block before 09:00 persists within the default range and leaves recurrence unchanged',async()=>{
  const ui=await launch(sample(),'2026-12-26');
  await ui.click('Time blocks');
  await ui.click('+ Add block');
  assert.equal(ui.get('From this week').value,'focus');
  ui.get('Block name').value='Early hike';
  await ui.fire(ui.get('Block name'),'input');
  ui.get('Start').value='05:15';ui.get('End').value='06:00';ui.get('Type').value='7';
  await submit(ui,'Start');
  assert.equal(ui.root.querySelector('.lwg-hour').textContent,'05:00');
  assert.deepEqual(ui.store.config.live.blocks.rules,sample().config.live.blocks.rules);
  const reopened=await launch(structuredClone(ui.store),'2026-12-26');
  await reopened.click('Time blocks');
  assert.ok(reopened.find('Select Sat, Dec 26 · 05:15–06:00 · Early hike · Deep rest'));
  await ui.click('Undo');
  assert.deepEqual(ui.store.config.live.blocks,sample().config.live.blocks);
});

test('Weekend time selection keeps 15-minute granularity, and a skipped default returns next week',async()=>{
  const ui=await launch();
  await ui.click('Time blocks');
  const sunday=ui.root.querySelectorAll('.lwg-lane')[6],gap=sunday.querySelector('.lwg-gap');
  await ui.fire(gap,'keydown',{key:'ArrowDown'});
  await ui.fire(gap,'keydown',{key:'ArrowDown',shiftKey:true});
  await ui.fire(gap,'click');
  assert.equal(ui.get('Start').value,'05:15');
  assert.equal(ui.get('End').value,'06:30');
  assert.equal(ui.get('Day',ui.root.querySelector('.lwb-form')).value,'2026-12-27');
  await ui.click('Cancel');
  const focus=date=>'Select Mon, Dec '+date+' · 09:00–10:30 · Focus · Deep work · Repeats weekly';
  await ui.click(focus(21));
  await ui.click('Skip this date');
  assert.ok(!ui.find(focus(21)));
  await ui.click('Following week');
  assert.ok(ui.find(focus(28)));
  await ui.click('Previous week');
  await ui.click('Undo');
  assert.ok(ui.find(focus(21)));
});

test('Category and individual scheduling create distinct blocks and return to the correct week',async()=>{
  const ui=await launch();
  await ui.click('Plan next week');
  await ui.click('Schedule category '+workshop);
  assert.equal(ui.get('From this week').value,'category:'+workshop);
  assert.equal(ui.get('Day',ui.root.querySelector('.lwb-form')).value,'2026-12-28');
  await submit(ui,'Start');
  assert.equal(ui.view.tab,'next');
  await ui.click('Schedule Confirm the room');
  assert.equal(ui.get('Block name').value,'Confirm the room');
  await submit(ui,'Start');
  assert.equal(ui.view.tab,'next');
  assert.equal(ui.view.src,BASE.slice('Chosen Hours/'.length));
  const items=ui.store.config.live.blocks.dates['2026-12-28'].items;
  assert.equal(items.length,2);
  assert.equal(items[0].category,workshop);
  assert.equal(items[1].category,undefined);
  assert.equal(items[1].name,'Confirm the room');
  assert.equal(ui.store.files[BASE],sample().files[BASE]);
  assert.equal(ui.store.files[NEXT],sample().files[NEXT]);
});

test('Navigation retains chosen base week and selected quarter across the ISO year boundary',async()=>{
  const ui=await launch();
  await ui.click('All weeks');
  await ui.click('Open 2026-W53');
  assert.equal(ui.view.src,NEXT.slice('Chosen Hours/'.length));
  await ui.click('Plan next week');
  assert.equal(ui.view.path,'Weeks/2027-W01.md');
  assert.equal(ui.view.quarter,'Quarters/2027-Q1.md');
  assert.ok(ui.find('Pick step Ask the gallery for dates · Career · Host a community exhibit'));
  await ui.click('Previous quarter');
  await ui.click('Quarter');
  assert.equal(ui.view.quarter,Q4.slice('Chosen Hours/'.length));
  await ui.click('Plan next week');
  assert.equal(ui.view.quarter,Q4.slice('Chosen Hours/'.length));
  assert.equal(ui.view.src,NEXT.slice('Chosen Hours/'.length));assert.equal(ui.view.path,'Weeks/2027-W01.md');
  assert.ok(ui.find(pick));
  assert.deepEqual(ui.writes,[]);
});

test('A Jan–Mar 2027 vision can feed Jan 4–10 without changing a December pick',async()=>{
  const ui=await launch();
  await ui.click('Plan next week');
  await ui.click(pick);
  const before=structuredClone(ui.store);
  await ui.click('Open week'); // Base week is Dec 28–Jan 3.
  await ui.click('Quarter');
  await ui.click('Next quarter');
  assert.match(ui.root.textContent,/Jan–Mar 2027/);
  await ui.click('Add goal to Self');
  ui.get('What success looks like').value='One completed sketchbook';
  ui.get('First possible step').value='Choose a sketchbook';
  await ui.press('Self goal','Enter','Draw outdoors');
  await ui.click('Plan next week');
  assert.equal(ui.view.path,'Weeks/2027-W01.md');
  await ui.click('Pick step Choose a sketchbook · Self · Draw outdoors');
  assert.ok(ui.find('Complete Choose a sketchbook',ui.group('Draw outdoors')));
  assert.match(ui.store.files['Chosen Hours/Quarters/2027-Q1.md'],/One completed sketchbook/);
  assert.equal(ui.store.files[Q4],before.files[Q4]);
  assert.equal(ui.store.files[NEXT],before.files[NEXT]);
  for(const [key,value] of Object.entries(before.config.live.links))
    assert.equal(ui.store.config.live.links[key],value);
});
