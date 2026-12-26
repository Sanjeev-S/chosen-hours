'use strict';

const STEP = 15;
const clock = n => [Math.floor(n / 60), n % 60].map(x => String(x).padStart(2, '0')).join(':');
const span = (a, b) => clock(a) + '–' + clock(b);
const clamp = (n, low, high) => Math.max(low, Math.min(n, high));

const FULL_DAY = Object.freeze({start:0, end:1440});
const DEFAULT_HOURS = Object.freeze({start:5*60, end:21*60});
function validHours(range) {
  return Number.isInteger(range?.start) && Number.isInteger(range?.end) &&
    range.start >= 0 && range.start < range.end && range.end <= FULL_DAY.end;
}
const displayHours = range => validHours(range) ? range : DEFAULT_HOURS;

// Callers pass a single free interval, so a drag can never replace another block.
function selectRange(low, high, anchor, edge) {
  const start = Math.max(low, Math.floor(clamp(anchor, low, high - 0.001) / STEP) * STEP);
  if (edge == null) return [start, Math.min(high, start + 60)];
  const snap = Math.round(edge / STEP) * STEP;
  if (edge < anchor && start > low) {
    return [Math.max(low, Math.min(snap, start - STEP)), start];
  }
  return [start, Math.min(high, Math.max(start + STEP, snap))];
}

function grid(host, ctx) {
  const doc = host.ownerDocument;
  function el(parent, tag, cls, text) {
    const node = doc.createElement(tag);
    node.className = cls;
    if (text !== undefined) node.textContent = text;
    parent.appendChild(node);
    return node;
  }
  function button(parent, cls, label, click) {
    const b = el(parent, 'button', cls);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.addEventListener('click', click);
    return b;
  }
  const {start:first, end:last} = displayHours(ctx.hours);
  const pct = n => n * 100 / (last - first) + '%';
  function place(node, a, b) {
    node.style.top = pct(a - first);
    node.style.height = pct(b - a);
  }
  const root = el(host, 'div', 'lwg-root');
  const board = el(root, 'div', 'lwg-grid');
  board.style.setProperty('--lwg-count', String((last - first) / 60));
  board.style.setProperty('--lwg-offset', String((first % 60) / 60));
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', ctx.bulk ? 'Choose repeating blocks' : 'Weekly schedule');
  el(board, 'div', 'lwg-corner');
  const stamps = ctx.dates.map(date => {
    const day = new Date(date + 'T00:00:00Z');
    const short = day.toLocaleDateString('en-US', {weekday:'short', timeZone:'UTC'});
    const stamp = day.toLocaleDateString('en-US', {weekday:'short', month:'short', day:'numeric', timeZone:'UTC'});
    const head = ctx.bulk ? el(board, 'div', 'lwg-head') :
      button(board, 'lwg-head', 'View ' + stamp, () => ctx.onDay(date));
    if (date === ctx.today) head.setAttribute('aria-current', 'date');
    el(head, 'span', 'lwg-dow', short);
    el(head, 'strong', 'lwg-number', day.getUTCDate());
    return stamp;
  });
  const axis = el(board, 'div', 'lwg-axis');
  axis.setAttribute('aria-hidden', 'true');
  // Keep ticks on the wall clock even when the window starts at e.g. 05:30.
  // Leave room for both exact endpoint labels.
  const ticks=[first];
  for(let n=Math.ceil((first+18)/60)*60;n<=last-18;n+=60)ticks.push(n);
  ticks.push(last);
  for (const n of ticks) {
    const label = el(axis, 'span', 'lwg-hour', clock(n));
    label.style.top = pct(n - first);
  }

  function free(lane, date, stamp, low, high) {
    if (ctx.bulk || high <= low) return;
    const gap = button(lane, 'lwg-gap', '', ev => {
      // Native activation from Enter, Space or a screen reader has no pointer gesture.
      if (!ev.detail) ctx.onAdd(date, selection[0], selection[1]);
    });
    place(gap, low, high);
    const ghost = el(lane, 'span', 'lwg-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.hidden = true;
    let drag = null;
    let selection = selectRange(low, high, low);
    function describe() {
      gap.setAttribute('aria-label', 'Add block on ' + stamp + ' · ' + span(...selection));
    }
    describe();
    gap.setAttribute('aria-description', 'Up or down changes the start. Shift and an arrow changes the end. Enter adds the block.');
    const minuteAt = y => {
      const rect = lane.getBoundingClientRect();
      return clamp(first + (y - rect.top) * (last - first) / rect.height, low, high - 0.001);
    };
    function preview(range) {
      selection = range;
      place(ghost, ...selection);
      const text = span(...selection);
      if (ghost.textContent !== text) ghost.textContent = text;
      ghost.hidden = false;
    }
    function hide() {
      ghost.hidden = true;
      selection = selectRange(low, high, low);
      describe();
    }
    function move(ev) {
      if (!drag) {
        if (ev.pointerType === 'mouse') preview(selectRange(low, high, minuteAt(ev.clientY)));
        return;
      }
      if (ev.pointerId !== drag.id) return;
      const moved = Math.abs(ev.clientY - drag.y) >= 4;
      preview(selectRange(low, high, drag.anchor, moved ? minuteAt(ev.clientY) : undefined));
    }
    gap.addEventListener('pointerdown', ev => {
      if (ev.button !== 0 || ev.isPrimary === false || drag) return;
      drag = {id:ev.pointerId, y:ev.clientY, anchor:minuteAt(ev.clientY)};
      gap.setPointerCapture(ev.pointerId);
      move(ev);
    });
    gap.addEventListener('pointermove', move);
    gap.addEventListener('pointerleave', () => { if (!drag) hide(); });
    gap.addEventListener('pointerup', ev => {
      if (!drag || ev.pointerId !== drag.id) return;
      move(ev);
      const [start, end] = selection;
      drag = null;
      hide();
      ctx.onAdd(date, start, end);
    });
    function cancel(ev) {
      if (drag && ev.pointerId === drag.id) { drag = null; hide(); }
    }
    gap.addEventListener('lostpointercapture', cancel);
    gap.addEventListener('pointercancel', cancel);
    gap.addEventListener('focus', () => { if (!drag) preview(selection); });
    gap.addEventListener('blur', () => { if (!drag) hide(); });
    gap.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') {
        drag = null;
        hide();
        return;
      }
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
      ev.preventDefault();
      ev.stopPropagation();
      const delta = ev.key === 'ArrowDown' ? STEP : -STEP;
      const [a,b] = selection;
      if (ev.shiftKey) preview([a, Math.min(high, Math.max(a + STEP, b + delta))]);
      else {
        const next = clamp(a + delta, low, Math.max(low, high - STEP));
        preview([next, Math.min(high, next + b - a)]);
      }
      describe();
      ghost.scrollIntoView?.({block:'nearest',inline:'nearest'});
    });
  }
  ctx.dates.forEach((date, index) => {
    const stamp = stamps[index];
    const lane = el(board, 'div', 'lwg-lane' + (index >= 5 ? ' lwg-weekend' : ''));
    const blocks = [...ctx.days[index]].sort((a,b) => a.start - b.start || a.end - b.end);
    let cursor = first;
    for (const b of blocks) {
      if(b.end<=first || b.start>=last)continue;
      // Clip the painting and free space only. Editing, recurrence and
      // assistive labels always use the original block and its full times.
      const start=Math.max(b.start,first),end=Math.min(b.end,last);
      free(lane, date, stamp, cursor, start);
      cursor = Math.max(cursor, end);
      const repeats = ctx.repeats(date, b);
      const detail = [stamp, span(b.start,b.end), b.name, b.category && 'Category · '+b.category,
        ctx.typeLabel?.(b.type), repeats ? 'Repeats weekly' : ''].filter(Boolean).join(' · ');
      const title = (ctx.bulk ? 'Repeat ' : 'Select ') + detail;
      const tile = button(lane, 'lwg-tile lwg-type-' + b.type, title, () => ctx.onSelect(date, b));
      tile.setAttribute('title', detail);
      place(tile,start,end);
      const duration = end - start;
      tile.dataset.size = duration <= 20 ? 'tiny' : duration <= 40 ? 'short' : duration < 75 ? 'medium' : 'long';
      const caption = el(tile, 'span', 'lwg-title');
      if(b.category){
        const icon = el(caption,'span','lwg-category');
        icon.setAttribute('aria-hidden','true');
        ctx.setIcon(icon,'folder');
      }
      el(caption,'span','lwg-name',b.name);
      if (duration >= 75) el(tile, 'span', 'lwg-time', span(b.start,b.end));
      if (ctx.bulk || repeats) {
        const icon = el(tile, 'span', 'lwg-symbol');
        icon.setAttribute('aria-hidden', 'true');
        ctx.setIcon(icon, ctx.bulk ? (ctx.chosen(date,b) ? 'check-square' : 'square') : 'repeat');
      }
      if (ctx.bulk) tile.setAttribute('aria-pressed', String(ctx.chosen(date,b)));
      else if (ctx.selected(date,b)) tile.classList.add('lwg-active');
    }
    free(lane, date, stamp, cursor, last);
  });
  return root;
}

module.exports = grid;
grid.displayHours = displayHours;
grid.validHours = validHours;
grid.fullDay = FULL_DAY;
grid.selectRange = selectRange;
