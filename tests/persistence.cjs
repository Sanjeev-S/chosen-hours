'use strict';
// Isolated child. Only synthetic JSON travels on stdin and stdout.
const fs=require('node:fs'),assert=require('node:assert/strict');
const path=require('node:path'),{launch}=require('./mock-obsidian.cjs');
const bundle=fs.readFileSync(path.join(__dirname,'../dist/main.js'),'utf8');
async function run(){
  const {store,phase}=JSON.parse(fs.readFileSync(0,'utf8'));
  const ui=await launch(store,['2026-12-21','2026-12-28','2027-01-04','2027-01-11','2027-01-11'][phase],bundle);
  const title='Choose six prints';
  if(!phase){
    await ui.click('Plan next week');await ui.click('Pick step '+title+' · Career · Publish a portfolio');
  }else if(phase<3){
    await ui.click('Plan next week');await ui.click('Pick '+title);
  }else if(phase===3){
    const box=ui.get('Complete '+title);box.checked=true;await ui.fire(box,'change');
  }else{
    assert.ok(ui.get('Complete '+title).checked);
    await ui.click('Quarter');await ui.click('Previous quarter');await ui.click('Show completed (5)');
    assert.ok(ui.get('Reopen step '+title).checked);assert.deepEqual(ui.writes,[]);
  }
  process.stdout.write(JSON.stringify(ui.store));
}
run().catch(error=>{console.error(error);process.exitCode=1;});
