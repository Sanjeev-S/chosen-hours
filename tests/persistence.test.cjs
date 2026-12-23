'use strict';
const {sample}=require('./mock-obsidian.cjs'),test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
test('Packaged plugin, five independent processes and temporary disk round trips, pick through twice-carried completion',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'planner-synthetic-')),file=path.join(dir,'snapshot.json');
  try{
    const before=sample();
    fs.writeFileSync(file,JSON.stringify(before),{mode:0o600,flag:'wx'});
    const history={};
    for(let phase=0;phase<5;phase++){
      const store=JSON.parse(fs.readFileSync(file,'utf8'));
      const run=spawnSync(process.execPath,[path.join(__dirname,'persistence.cjs')],{
        input:JSON.stringify({store,phase}),encoding:'utf8',timeout:12000
      });
      assert.equal(run.status,0,run.stderr);
      const result=JSON.parse(run.stdout);
      if(phase===0)history['Chosen Hours/Weeks/2026-W53.md']=result.files['Chosen Hours/Weeks/2026-W53.md'];
      if(phase===1)history['Chosen Hours/Weeks/2027-W01.md']=result.files['Chosen Hours/Weeks/2027-W01.md'];
      for(const [name,body] of Object.entries(history))assert.equal(result.files[name],body);
      if(phase===4)assert.deepEqual(result,store);
      fs.writeFileSync(file,run.stdout);
    }
    const final=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.deepEqual(final.config.live.blocks,before.config.live.blocks);
    assert.match(final.files['Chosen Hours/Quarters/2026-Q4.md'],/\[x\] Choose six prints %%lw-step:/);
    assert.match(final.files['Chosen Hours/Weeks/2027-W02.md'],/\[x\] Choose six prints %%lw-pick:/);
    assert.equal(final.files['Chosen Hours/Quarters/2027-Q1.md'],before.files['Chosen Hours/Quarters/2027-Q1.md']);
  }finally{
    if(fs.existsSync(file))fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
});
