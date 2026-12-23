'use strict';

// Edits target the source itself. Never serialize a projected task list over a note.
const labels = ['Work', 'Study'];
const columns = ['Count', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Total'];
const checkbox = /^([ \t]*[-+*][ \t]+\[)([ xX])(\](?:[ \t]+|$))(.*)$/;
// The token belongs to the destination checkbox only. Reading or selecting
// an earlier task never requires editing its note.
const token = /^\d{4}-(?:W\d\d|Q[1-4]):\d{4}-W\d\d:[a-f0-9]{32}$/;
const marker = /[ \t]+%%lw-pick:(\d{4}-(?:W\d\d|Q[1-4]):\d{4}-W\d\d:[a-f0-9]{32})%%$/;
const key = value => value.trim().toLowerCase();
const index = (value, size) => Number.isInteger(value) && value >= 0 && value < size;

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}

function blankWeek() {
  return [
    '### Other', '', '### Focus', '',
    '| ' + columns.join(' | ') + ' |',
    '| :--- |' + ' :---: |'.repeat(8),
    ...labels.map(name => '| ' + name + ' |' + '  |'.repeat(8)), ''
  ].join('\n');
}

function readSource(text) {
  requireValue(typeof text === 'string', 'Expected a Markdown note.');
  const eol = text.match(/\r\n|\n|\r/)?.[0] || '\n';
  const lines = text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g).filter(Boolean);
  const raw = lines.map(line => line.replace(/[\r\n]+$/, ''));
  const groups = [];
  let focus = -1, group, fence, frontmatter = /^﻿?---\s*$/.test(raw[0] || '');
  for (let line = 0; line < raw.length; line++) {
    const value = raw[line];
    if (frontmatter) {
      if (line && /^(?:---|\.\.\.)\s*$/.test(value)) frontmatter = false;
      continue;
    }
    if (fence) {
      if (fence.test(value)) fence = null;
      continue;
    }
    const opening = value.match(/^\s*(\x60{3,}|~{3,})/);
    if (opening) {
      fence = new RegExp('^\\s*' + opening[1][0] + '{' + opening[1].length + ',}\\s*$');
      continue;
    }
    const heading = value.match(/^###[ \t]+(.+?)\s*$/) ||
      value.match(/^\*\*(Priorities|Other)\*\*\s*$/i);
    if (heading) {
      const name = heading[1].trim();
      if (key(name) === 'focus') { focus = line; break; }
      requireValue(name && !groups.some(g => key(g.name) === key(name)),
        'Give each weekly category a unique name.');
      group = {name, start: line, tasks: [], blanks: []};
      groups.push(group);
      continue;
    }
    if (!group) continue;
    requireValue(!/^#{1,2}[ \t]/.test(value), 'Keep weekly categories together above Focus.');
    const match = value.match(checkbox);
    if (!match) continue;
    const content = match[4].trim();
    const id = content.match(marker)?.[1];
    const task = content.replace(marker, '').trim();
    if (task) group.tasks.push({line, text: task, done: match[2] !== ' ', ...(id ? {pickId:id} : {})});
    else if (match[2] === ' ' && !/^\s/.test(value)) group.blanks.push(line);
  }
  requireValue(focus >= 0, 'Missing the ### Focus section. Check the weekly note.');
  groups.forEach((g, i) => { g.end = groups[i + 1]?.start ?? focus; });

  let header = focus + 1;
  while (header < raw.length && !raw[header].trim()) header++;
  const cells = n => {
    const row = raw[n]?.split('|');
    requireValue(row?.length === 11 && !row[0].trim() && !row[10].trim(),
      'Check the weekly Focus table. Each row needs nine cells.');
    return row;
  };
  const headings = cells(header);
  requireValue(columns.every((name, i) => key(headings[i + 1]) === key(name)),
    'The Focus table needs Count, Mon through Sun, and Total.');
  const counts = [], rows = [];
  for (let i = 0; i < labels.length; i++) {
    const line = header + 2 + i, parts = cells(line);
    requireValue(key(parts[1]) === key(labels[i]), 'Expected Work and Study rows in the Focus table.');
    for (const part of parts.slice(2, 9)) {
      const value = part.trim();
      requireValue(!value || (/^\d+$/.test(value) && Number.isSafeInteger(+value)),
        'Use nonnegative whole numbers or empty cells in Focus.');
      counts.push(value ? +value : null);
    }
    rows.push({line, parts});
  }
  return {eol, lines, raw, groups, focus, rows, counts};
}

function parse(text) {
  const {groups, counts} = readSource(text);
  return {groups: groups.map(({name, tasks}) => ({name, tasks})), counts};
}

function oneLine(value, label) {
  requireValue(typeof value === 'string' && value.trim() && !/[\r\n\0]/.test(value),
    'Use one nonempty line for ' + label + '.');
  requireValue(!value.includes('%%lw-pick:'), 'Remove the reserved copy marker from the text.');
  return value.trim();
}

function annotated(op) {
  const text = oneLine(op.text, 'the task');
  if (op.pickId == null) return text;
  requireValue(token.test(op.pickId), 'Invalid copy identifier.');
  return text + ' %%lw-pick:' + op.pickId + '%%';
}

// Move the original lines rather than rebuilding tasks from their display text.
// Notes under a task move with it. Standalone notes need an explicit decision.
function removeGroup({groups, lines, raw}, op) {
  const group = groups.find(g => g.name === op.name);
  const changed = 'The category changed. Refresh the week and try again.';
  requireValue(group, changed);
  requireValue(key(group.name) !== 'other', 'Other is reserved for uncategorized tasks.');
  if (op.expectedTasks !== undefined) {
    const expected = op.expectedTasks;
    requireValue(Array.isArray(expected) && expected.length === group.tasks.length &&
      group.tasks.every((t,i) => ['line','text','done','pickId'].every(k => t[k] === expected[i]?.[k])), changed);
  }
  const filled = group.tasks.length > 0;
  requireValue(!filled || op.moveToOther === true, 'Confirm moving all tasks to Other before deleting this category.');
  const taskLines = new Set(group.tasks.map(t => t.line));
  const placeholders = new Set(group.blanks);
  let parent = false;
  for (let i = group.start + 1; i < group.end; i++) {
    if (!raw[i].trim() || placeholders.has(i)) continue;
    if (taskLines.has(i) && !/^[ \t]/.test(raw[i])) { parent = true; continue; }
    requireValue(parent && /^[ \t]/.test(raw[i]) && !/^\s*(?:\x60{3,}|~{3,})/.test(raw[i]),
      'This category contains separate notes or unusual indentation. Move that content before deleting it.');
  }
  const count = group.end - group.start;
  if (filled) {
    const other = groups.find(g => key(g.name) === 'other');
    const names = new Set(other?.tasks.map(t => key(t.text)));
    for (const task of group.tasks) {
      requireValue(!names.has(key(task.text)), 'Moving these tasks to Other would duplicate a task. Rename one first.');
      names.add(key(task.text));
    }
    if (!other) {
      // A legacy week may lack Other. Keep the entire body in place.
      lines[group.start] = '### Other' + lines[group.start].slice(raw[group.start].length);
      return lines.join('');
    }
    const body = lines.slice(group.start + 1, group.end).join('');
    lines.splice(group.start, count);
    lines.splice(other.end > group.start ? other.end - count : other.end, 0, body);
  } else {
    lines.splice(group.start, count);
  }
  return lines.join('');
}

function transform(text, op) {
  if (op?.kind === 'pickMany') {
    requireValue(Array.isArray(op.tasks), 'Select tasks to copy.');
    return op.tasks.reduce((week, task) => task.done ? week :
      transform(week, {kind:'pick', name:task.name, text:task.text, pickId:task.pickId}), text);
  }
  const {eol, lines, raw, groups, focus, rows, counts} = readSource(text);
  const replaceLine = (n, value) => { lines[n] = value + lines[n].slice(raw[n].length); };
  requireValue(op && typeof op.kind === 'string', 'Unknown weekly action.');
  if (op.kind === 'removeGroup') return removeGroup({groups, lines, raw}, op);
  if (['renameTask','removeTask','unpick','toggle'].includes(op.kind)) {
    const group = groups.find(g => g.start < op.line && op.line < g.end);
    const task = group?.tasks.find(t => t.line === op.line);
    requireValue(task && task.text === op.text && task.pickId === op.pickId &&
      (op.name === undefined || group.name === op.name) &&
      (op.kind === 'toggle' || op.done === undefined || task.done === op.done),
      'The task changed. Refresh the week and try again.');
    const line = raw[task.line];
    if (op.kind === 'toggle') {
      requireValue(typeof op.done === 'boolean', 'Choose a completion state.');
      if (task.done === op.done) return text;
      replaceLine(task.line, line.replace(checkbox,
        (_, prefix, state, after, rest) => prefix + (op.done ? 'x' : ' ') + after + rest));
    } else if (op.kind === 'renameTask') {
      const value = oneLine(op.value, 'the task');
      const end = line.trimEnd().replace(marker, '').trimEnd().length;
      replaceLine(task.line, line.slice(0, end - task.text.length) + value + line.slice(end));
    } else {
      if (op.kind === 'unpick') {
        requireValue(task.pickId && op.path === 'Weeks/' + task.pickId.split(':')[1] + '.md' &&
          groups.flatMap(g=>g.tasks).filter(t=>t.pickId===task.pickId).length===1,
          'This priority has no unique copy identifier for this week.');
      }
      let next = task.line + 1;
      while (next < focus && !raw[next].trim()) next++;
      const indent = s => s.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length;
      if (indent(raw[next]) > indent(line)) {
        // Direct deletion can promote a checklist subtree. Never delete a
        // child or guess how to reparent a paragraph, attachment or fence.
        const message = 'This task has other indented content. Move it before deleting the task.';
        requireValue(op.keepChildren === true, message);
        const prefix = line.match(/^[ \t]*/)[0], child = raw[next].match(/^[ \t]*/)[0];
        const taskLines = new Set(group.tasks.map(t=>t.line));
        for (let i=next; i<group.end; i++) {
          if (!raw[i].trim()) continue;
          if (indent(raw[i]) <= indent(line)) break;
          requireValue(taskLines.has(i) && raw[i].startsWith(child), message);
          replaceLine(i, prefix + raw[i].slice(child.length));
        }
      }
      lines.splice(task.line, 1);
    }
  } else if (op.kind === 'count') {
    const {row, col, value} = op;
    requireValue(index(row, 2) && index(col, 7) && (value === null || (Number.isSafeInteger(value) && value >= 0)),
      'Choose a day and enter a nonnegative whole number or leave it blank.');
    const {line, parts} = rows[row];
    counts[row * 7 + col] = value;
    const values = counts.slice(row * 7, row * 7 + 7).filter(v => v !== null);
    const total = values.reduce((a, b) => a + b, 0);
    requireValue(Number.isSafeInteger(total), 'Focus total is too large.');
    parts[col + 2] = ' ' + (value ?? '') + ' ';
    parts[9] = ' ' + (values.length ? total : '') + ' ';
    replaceLine(line, parts.join('|'));
  } else {
    const name = oneLine(op.name, 'the category name');
    const i = groups.findIndex(g => key(g.name) === key(name)), group = groups[i];
    requireValue(key(name) !== 'focus', 'Focus is reserved for the weekly table.');
    if (op.kind === 'addGroup' || (op.kind === 'pick' && !group)) {
      requireValue(!group, 'That category already exists.');
      const pick = op.kind === 'pick';
      const before = pick ? groups.find(g => key(g.name) === 'other') : groups[0];
      const firstTask = pick ? '- [ ] ' + annotated(op) + eol : '';
      lines.splice(before?.start ?? focus, 0, '### ' + name + eol + firstTask + eol);
    } else if (op.kind === 'move') {
      requireValue(group && index(op.to, groups.length), 'The category order changed. Refresh the week.');
      if (op.to === i) return text;
      const sections = groups.map(g => lines.slice(g.start, g.end).join(''));
      sections.splice(op.to, 0, sections.splice(i, 1)[0]);
      lines.splice(groups[0].start, focus - groups[0].start, sections.join(''));
    } else if (op.kind === 'addTask' || op.kind === 'pick') {
      requireValue(group, 'The category changed. Refresh the week.');
      const task = annotated(op);
      if (op.kind === 'pick' && group.tasks.some(t => key(t.text) === key(op.text))) return text;
      const blank = group.blanks.at(-1);
      if (blank !== undefined && blank > (group.tasks.at(-1)?.line ?? -1)) {
        replaceLine(blank, raw[blank].trimEnd() + ' ' + task);
      } else {
        let at = group.end;
        while (at > group.start + 1 && !raw[at - 1].trim()) at--;
        lines.splice(at, 0, '- [ ] ' + task + eol);
      }
    } else {
      throw new Error('Unknown weekly action.');
    }
  }
  return lines.join('');
}

module.exports = {parse, transform, blankWeek};
