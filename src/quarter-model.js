'use strict';

const names = ['Career', 'Self', 'Relationship'];
const months = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];
const tag = /[ \t]+%%lw-step:([0-9a-f]{32})%%$/;
const goalTag = /[ \t]+%%lw-goal:([0-9a-f]{32})%%$/;
const strayMarker = /%%lw-(?:goal|step|pick):/;
const validID = /^[0-9a-f]{32}$/;
// Mark the title in place. Never move, reconstruct or detach the subtree.
const removedPrefix = '**Removed** %%lw-removed%% ';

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
      const title = goal[2].trim(), removed = title.startsWith(removedPrefix);
      const body = removed ? title.slice(removedPrefix.length) : title;
      const goalId = body.match(goalTag)?.[1];
      const text = body.replace(goalTag,'');
      check(text.trim() && !text.includes('%%lw-removed%%'),
        'Check the removed goal marker on line ' + (line + 1) + '.');
      area.goals.push({line, text:text.trim(), done:/[xX]/.test(goal[1] || ''),
        ...(goalId ? {goalId} : {}), ...(removed ? {removed:true} : {})});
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
    // Hand-edited notes can contain two identically titled goals on one axis.
    // Hiding one of them must never make a name-only link look unambiguous.
    const seen = new Map();
    for (const goal of goals) {
      const key = goal.text.toLowerCase();
      if (seen.has(key)) goal.sharedTitle = seen.get(key).sharedTitle = true;
      else seen.set(key, goal);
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
  return {areas:read(text).areas.map(({name, goals}) => ({
    name, goals:goals.filter(g => !g.removed), removed:goals.filter(g => g.removed)
  }))};
}

function wording(s, items, prior) {
  check(typeof s === 'string' && s.trim() && !/[\r\n\0]/.test(s), 'Enter one goal or step per line.');
  const value = s.trim();
  check(!strayMarker.test(value) && !value.includes('%%lw-removed%%'), 'Remove the reserved planner marker from the text.');
  const duplicate = items.find(item => item !== prior && item.text.toLowerCase() === value.toLowerCase());
  check(!duplicate, duplicate?.removed ? 'Restore this goal from Removed goals or choose another name.' :
    'That item already exists in this list.');
  return value;
}

function transform(text, op) {
  const changingVisibility = op.kind === 'removeGoal' || op.kind === 'restoreGoal';
  if (changingVisibility || (op.kind === 'toggleGoal' && op.snapshot !== undefined))
    check(text === op.snapshot, 'The quarter changed. Refresh and review the goal again.');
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
  check(goal && goal.text === ref.text && goal.goalId === ref.goalId && goal.removed === ref.removed &&
    (op.kind === 'toggleGoal' || ref.done === undefined || goal.done === ref.done),
    'The goal changed. Refresh the quarter and try again.');
  if (changingVisibility) {
    check(!unfinished, 'Close the unfinished Markdown section in the quarterly note.');
    check(!!goal.removed === (op.kind === 'restoreGoal'), 'Review the goal again.');
    const line = goal.line;
    const start = raw[line].match(/^-\s+(?:\[[ xX]\]\s+)?/)[0].length;
    const body = lines[line].slice(start);
    lines[line] = lines[line].slice(0, start) +
      (goal.removed ? body.slice(removedPrefix.length) : removedPrefix + body);
    return lines.join('');
  }
  // Only verified weekly completion can update an archived source.
  check(!goal.removed || (op.done === true && (op.kind === 'toggleStep' && op.stepId ||
    op.kind === 'toggleGoal' && goal.goalId && !goal.steps?.length)),
    'Restore the goal before editing it.');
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
    check(goal.sharedTitle === ref.sharedTitle, 'The goal list changed. Refresh the quarter.');
    const value = wording(op.value, step ? steps : area.goals, item);
    const end = original.trimEnd().replace(step ? tag : goalTag,'').trimEnd().length;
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
  } else if (op.kind === 'removeStep') {
    let next = line + 1;
    while (next < area.end && !raw[next].trim()) next++;
    check(next >= area.end || depth(raw[next]) <= depth(original),
      'This item has indented content. Move it before deleting the item.');
    lines.splice(line, 1);
  } else {
    throw new Error('Unknown quarterly action.');
  }
  return lines.join('');
}

// The original quarterly note remains plain Markdown. Bind only the exact
// displayed row, under a full snapshot check in the caller. Never match a
// completion by a title, position, current quarter or nearest similar item.
function bind(raw,row,id){
  check(validID.test(id),'Invalid source identity.');
  const q=read(raw),area=q.areas.find(a=>a.name===row.source[1]);
  const goal=area?.goals.find(g=>g.line===row.goalLine);
  const item=row.isGoal?goal:goal?.steps?.find(s=>s.line===row.line);
  const existing=row.isGoal?goal?.goalId:item?.stepId;
  check(!q.unfinished&&goal&&!goal.removed&&!goal.done&&goal.text===row.source[2]&&
    item&&!item.done&&item.line===row.line&&existing===row.sourceId&&!strayMarker.test(item.text)&&
    (row.isGoal ? !goal.steps?.length&&row.source[3]==='' : item.text===row.source[3]),
    'The source changed. Refresh the board.');
  const marker=(row.isGoal?'%%lw-goal:':'%%lw-step:')+id+'%%';
  if(existing){
    check(existing===id&&raw.split(marker).length===2,'The source marker is ambiguous.');
    return raw;
  }
  check(!raw.includes(marker),'The source marker is already in use.');
  const head=q.raw[row.line].trimEnd();
  q.lines[row.line]=head+' '+marker+q.lines[row.line].slice(head.length);
  return q.lines.join('');
}
function complete(raw,id,isGoal=false){
  const marker=(isGoal?'%%lw-goal:':'%%lw-step:')+id+'%%';
  check(validID.test(id)&&raw.split(marker).length===2,
    'The source marker is missing or duplicated.');
  const q=read(raw);
  check(!q.unfinished,'The quarter note is incomplete.');
  for(const area of q.areas)for(const goal of area.goals){
    if(isGoal){
      if(goal.goalId!==id)continue;
      check(!strayMarker.test(goal.text),'The goal has conflicting markers.');
      if(goal.done)return raw;
      check(!goal.steps?.length,'This goal now has steps. Review it in Quarter.');
      return transform(raw,{...goal,name:area.name,kind:'toggleGoal',done:true});
    }
    const step=goal.steps?.find(s=>s.stepId===id);
    if(!step)continue;
    check(!strayMarker.test(step.text),'The step has conflicting markers.');
    return step.done?raw:transform(raw,{...step,name:area.name,goal,kind:'toggleStep',done:true});
  }
  throw Error(isGoal?'The linked goal is no longer in this quarter.':'The linked step is no longer in this quarter.');
}
module.exports = {quarterFor, blankQuarter, parseQuarter, transform, bind, complete};
