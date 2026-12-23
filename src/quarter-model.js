'use strict';

const names = ['Career', 'Self', 'Relationship'];
const months = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];
const tag = /[ \t]+%%lw-step:([0-9a-f]{32})%%$/;
const validID = /^[0-9a-f]{32}$/;

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function quarterFor(day) {
  const date = new Date(day + 'T00:00:00Z');
  check(Number.isFinite(+date) && date.toISOString().slice(0, 10) === day, 'Choose a valid date.');
  const year = day.slice(0, 4), i = Math.floor(date.getUTCMonth() / 3);
  const id = year + '-Q' + (i + 1);
  return {id, path:'Quarters/' + id + '.md', label:months[i] + ' ' + year};
}

function blankQuarter() {
  return names.map(name => '## ' + name).join('\n\n') + '\n';
}

const depth = s => s.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length;

function read(text) {
  check(typeof text === 'string', 'Expected a quarterly note.');
  const eol = text.match(/\r\n|\n|\r/)?.[0] || '\n';
  const lines = text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g).filter(Boolean);
  const raw = lines.map(s => s.replace(/[\r\n]+$/, ''));
  const areas = names.map(name => ({name, goals:[], start:-1, end:lines.length}));
  // Keep formatting information out of the public goal and step objects.
  const children = new Map();
  let area, parent, fence, front = /^\uFEFF?---\s*$/.test(raw[0] || '');
  for (let line = 0; line < lines.length; line++) {
    const s = raw[line];
    if (front) {
      if (line && /^(---|\.\.\.)\s*$/.test(s)) front = false;
      continue;
    }
    if (fence) {
      if (parent) parent.after = line + 1;
      if (fence.test(s)) fence = null;
      continue;
    }
    if (!s.trim()) continue;
    if (!/^[ \t]/.test(s)) parent = null;
    if (parent) parent.after = line + 1;
    const opening = s.match(/^\s*(\x60{3,}|~{3,})/);
    if (opening) {
      fence = new RegExp('^\\s*' + opening[1][0] + '{' + opening[1].length + ',}\\s*$');
      continue;
    }
    // Stop at subsections too, so e.g. a reference list cannot turn into goals.
    if (/^#{1,6}(?:\s|$)/.test(s)) {
      if (area) area.end = line;
      const label = s.match(/^##\s+(.+?)\s*$/)?.[1].toLowerCase();
      area = areas.find(a => a.name.toLowerCase() === label);
      if (area) {
        check(area.start < 0, 'Keep a single ' + area.name + ' heading in the quarterly note.');
        area.start = line;
        // An existing indented note beneath a bare heading must not become
        // the first new goal's child when that goal is inserted.
        parent = {after:line + 1};
        children.set(line, parent);
      }
      continue;
    }
    if (!area) continue;
    // Legacy bare bullets are still goals. Only direct child checkboxes
    // become selectable steps. Nested notes and grandchildren stay intact.
    const goal = s.match(/^-\s+(?:\[([ xX])\](?:\s+|$))?(.*)$/);
    if (goal && goal[2].trim()) {
      area.goals.push({line, text:goal[2].trim(), done:/[xX]/.test(goal[1] || '')});
      parent = {after:line + 1, indent:null, steps:[]};
      children.set(line, parent);
    } else if (parent?.steps) {
      const bullet = s.match(/^([ \t]+)(?:[-+*]|\d+[.)])[ \t]+(.*)$/);
      if (!bullet) continue;
      if (!parent.indent || depth(bullet[1]) < depth(parent.indent)) {
        parent.indent = bullet[1];
        parent.steps.length = 0;
      }
      if (depth(bullet[1]) !== depth(parent.indent) || !/^[ \t]*[-+*]/.test(s)) continue;
      const step = bullet[2].match(/^\[([ xX])\][ \t]+(.+)$/);
      if (step && step[2].trim()) {
        const content=step[2].trim(), id=content.match(tag)?.[1];
        const body=content.replace(tag,'').trim();
        if(body)parent.steps.push({line,text:body,done:step[1]!==' ',...(id?{stepId:id}:{})});
      }
    }
  }
  check(areas.every(a => a.start >= 0),
    'Quarter note needs Career, Self and Relationship headings. Check the note before editing.');
  for (const {goals} of areas) {
    for (const goal of goals) {
      const {steps} = children.get(goal.line);
      if (steps.length) goal.steps = steps;
      // Only the explicit vision line immediately below this goal is editable.
      const vision = raw[goal.line + 1]?.match(/^  \*\*Vision\*\* (.+)$/);
      if (vision) goal.vision = vision[1].trim();
    }
  }
  return {areas, lines, raw, eol, children, unfinished:front || !!fence};
}

function parseQuarter(text) {
  return {areas:read(text).areas.map(({name, goals}) => ({name, goals}))};
}

function wording(s, items, prior) {
  check(typeof s === 'string' && s.trim() && !/[\r\n\0]/.test(s), 'Enter one goal or step per line.');
  const value = s.trim();
  check(!/%%lw-(?:pick|step):/.test(value), 'Remove the reserved planner marker from the text.');
  check(!items.some(item => item !== prior && item.text.toLowerCase() === value.toLowerCase()),
    'That item already exists in this list.');
  return value;
}

function transform(text, op) {
  const {areas, lines, raw, eol, children, unfinished} = read(text);
  const area = areas.find(a => a.name === op?.name);
  check(area, 'Choose a quarterly area.');
  const insert = (at, entry) => {
    check(!unfinished, 'Close the unfinished Markdown section in the quarterly note.');
    const separator = /[\n\r]$/.test(lines[at - 1]) ? '' : eol;
    lines.splice(at, 0, separator + entry + eol);
    return lines.join('');
  };
  if (op.kind === 'addGoal') {
    const entry = '- [ ] ' + wording(op.text, area.goals) +
      (op.vision ? eol + '  **Vision** ' + wording(op.vision, []) : '') +
      (op.first ? eol + '  - [ ] ' + wording(op.first, []) : '');
    return insert(children.get(area.goals.at(-1)?.line ?? area.start).after, entry);
  }
  const step = ['addStep','toggleStep','renameStep','removeStep'].includes(op.kind);
  const ref = step ? op.goal : op;
  const goal = area.goals.find(g => g.line === ref?.line);
  check(goal && goal.text === ref.text &&
    (op.kind === 'toggleGoal' || ref.done === undefined || goal.done === ref.done),
    'The goal changed. Refresh the quarter and try again.');
  const {after, indent, steps} = children.get(goal.line);
  if (op.kind === 'addStep') {
    return insert(after, (indent || '  ') + '- [ ] ' + wording(op.text, steps));
  }
  const item = step ? steps.find(s => s.line === op.line) : goal;
  if (step) check(item && item.text === op.text && item.stepId===op.stepId &&
    (op.kind === 'toggleStep' || op.done === undefined || item.done === op.done),
    'The step changed. Refresh the quarter and try again.');
  const line = item.line;
  const original = raw[line];
  const ending = lines[line].slice(original.length);
  if (op.kind === 'renameGoal' || op.kind === 'renameStep') {
    const value = wording(op.value, step ? steps : area.goals, item);
    const end = (step ? original.trimEnd().replace(tag,'').trimEnd() : original.trimEnd()).length;
    let prefix = original.slice(0, end - item.text.length);
    if (/^\[[ xX]\](?:\s|$)/.test(value) && !prefix.includes('[')) prefix += '[ ] ';
    lines[line] = prefix + value + original.slice(end) + ending;
    if (!step && op.nextVision !== undefined && (goal.vision || '') !== op.nextVision) {
      check(!unfinished, 'Close the unfinished Markdown section in the quarterly note.');
      check((goal.vision || '') === (op.vision || ''), 'The vision changed. Refresh the quarter.');
      const next = op.nextVision ? '  **Vision** ' + wording(op.nextVision, []) : '';
      if (goal.vision !== undefined) {
        if (next) lines[line+1] = next + lines[line+1].slice(raw[line+1].length);
        else lines.splice(line+1, 1);
      } else if (next) {
        if (!ending) lines[line] += eol;
        lines.splice(line+1, 0, next + eol);
      }
    }
  } else if (op.kind === 'toggleGoal' || op.kind === 'toggleStep') {
    check(typeof op.done === 'boolean', 'Choose a completion state.');
    if (item.done === op.done) return text;
    const box = op.done ? '[x]' : '[ ]';
    lines[line] = original.replace(/^([ \t]*[-+*]\s+)(?:\[[ xX]\](\s+))?/, (_, dash, gap) =>
      dash + box + (gap || ' ')) + ending;
  } else if (op.kind === 'removeGoal' || op.kind === 'removeStep') {
    // A managed vision sentence belongs to this goal. Never remove actual
    // steps, arbitrary nested prose, or a sentence changed in another view.
    const withVision = !step && goal.vision !== undefined;
    if (!step) check(goal.vision === op.vision, 'The vision changed. Refresh the quarter.');
    let next = line + (withVision ? 2 : 1);
    while (next < area.end && !raw[next].trim()) next++;
    check(next >= area.end || depth(raw[next]) <= depth(original),
      'This item has indented content. Move it before deleting the item.');
    lines.splice(line, withVision ? 2 : 1);
  } else {
    throw new Error('Unknown quarterly action.');
  }
  return lines.join('');
}

// The original quarterly note remains plain Markdown. Bind only the exact
// displayed row, under a full snapshot check in the caller. Never match a
// completion by a title, position, current quarter or nearest similar step.
function bind(raw,row,id){
  check(validID.test(id),'Invalid source identity.');
  const q=read(raw),area=q.areas.find(a=>a.name===row.source[1]);
  const goal=area?.goals.find(g=>g.line===row.goalLine);
  const step=goal?.steps?.find(s=>s.line===row.line);
  check(!q.unfinished&&goal&&!goal.done&&goal.text===row.source[2]&&step&&!step.done&&
    step.text===row.source[3]&&step.stepId===row.stepId&&!step.text.includes('%%lw-step:'),
    'The source changed. Refresh the board.');
  const marker='%%lw-step:'+id+'%%';
  if(step.stepId){
    check(step.stepId===id&&raw.split(marker).length===2,'The source marker is ambiguous.');
    return raw;
  }
  check(!raw.includes(marker),'The source marker is already in use.');
  const head=q.raw[row.line].trimEnd();
  q.lines[row.line]=head+' '+marker+q.lines[row.line].slice(head.length);
  return q.lines.join('');
}
function complete(raw,id){
  check(validID.test(id)&&raw.split('%%lw-step:'+id+'%%').length===2,
    'The source marker is missing or duplicated.');
  const q=read(raw);
  check(!q.unfinished,'The quarter note is incomplete.');
  for(const area of q.areas)for(const goal of area.goals){
    const step=goal.steps?.find(s=>s.stepId===id);
    if(!step)continue;
    check(!step.text.includes('%%lw-step:'),'The step has conflicting markers.');
    return step.done?raw:transform(raw,{...step,name:area.name,goal,kind:'toggleStep',done:true});
  }
  throw Error('The linked step is no longer in this quarter.');
}
module.exports = {quarterFor, blankQuarter, parseQuarter, transform, bind, complete};
