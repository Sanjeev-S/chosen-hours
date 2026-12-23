'use strict';
const fs=require('node:fs');
const path=require('node:path');
const get=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const sub=(name,file)=>'const '+name+' = (() => { const module = {exports:{}};\n'+get(file)+'\nreturn module.exports;\n})();\n';
function source(){
  const code=["'use strict';",sub('weekModel','week-model.js'),sub('quarterModel','quarter-model.js'),
    sub('webLink','web-link.js'),sub('carryModel','carry-model.js'),sub('blockModel','block-model.js'),sub('blockGrid','block-grid.js'),
    sub('timeBlocks','weekly-blocks.js'),get('planner.js')].join('\n');
  new (require('node:vm').Script)(code);
  return code;
}
function build(dest){
  const script=source();
  fs.mkdirSync(dest,{recursive:true});
  fs.writeFileSync(path.join(dest,'main.js'),script);
  fs.writeFileSync(path.join(dest,'styles.css'),['planner.css','weekly-blocks.css','block-grid.css'].map(get).join('\n'));
  fs.writeFileSync(path.join(dest,'manifest.json'),get('../manifest.json'));
}
module.exports={source,build};
if(require.main===module)build(path.join(__dirname,'../dist'));
