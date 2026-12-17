// Animated workflow diagram for the case studies: draws it and downloads it.
//
// A page holds <figure class="wf-figure"> with a <script type="application/json">
// describing the workflow:
//   { title, subtitle, alt, file, view }
//   view:  { caption?, columns: [[node]], loops: [{ from, to, label? }] }
//   node:  { id, who, title, chips?: [[key, value]], verdicts?: [[ok|back|plain, label]],
//            child?: { nodes: [node], retry?: [fromIndex, toIndex] } }
//   child: a workflow this step runs, drawn in the platform's dashed frame under the step's card.
//   who:   human | script | agent | assist | review | action, coloured as in the platform.
// Columns run top to bottom, then on to the next column. One node per column gives a single row.
(function () {
  const SCRIPT_SRC = document.currentScript.src;
  const CARD = 240;
  const GAP = 42;
  const GUTTER = 108;
  const FRAME_TOP = 48;
  const FRAME_PAD = 30;
  const CHILD_GAP = 38;
  const FRAME_GAP = 20;
  const NARROW = window.matchMedia('(max-width: 1023px)');

  const ICONS = {
    human: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    agent: '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8V4M9 13v2M15 13v2"/>',
    script: '<path d="M4 17l6-6-6-6M12 19h8"/>',
    action: '<path d="M13 2L3 14h9l-1 8 10-12h-9z"/>',
  };
  ICONS.assist = ICONS.agent;
  ICONS.review = ICONS.agent;
  const ROLES = { human: 'Human', agent: 'Autonomous agent', assist: 'Agent assist', review: 'Agent, human review', script: 'Script', action: 'Action' };

  const KEY = { human: 'Person', agent: 'Agent', script: 'Script', action: 'Email or system' };

  // Literal colours, because the downloaded picture cannot see the page's variables.
  const CSS = `
    .wf { display: block; width: 100%; height: auto; margin: 0 auto; text-align: left; font-family: 'Inter', system-ui, sans-serif; }
    .wf-card { fill: #fff; stroke: #e2e8f0; stroke-width: 1.25; }
    .wf-icon { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    .wf-human { color: #c2410c; } .wf-agent { color: #6d28d9; } .wf-assist { color: #4d7c0f; } .wf-review { color: #4338ca; } .wf-script { color: #a16207; } .wf-action { color: #be185d; }
    .wf-who, .wf-frame-label, .wf-caption { font-size: 9.5px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; fill: #64748b; }
    .wf-title { font-family: 'Space Grotesk', 'Inter', sans-serif; font-size: 15px; font-weight: 600; letter-spacing: -0.01em; fill: #0f172a; }
    .wf-step { font-size: 13px; fill: #334155; }
    .wf-key { font-size: 11.5px; fill: #64748b; }
    .wf-item { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 10.5px; fill: #334155; }
    .wf-frame { fill: #f8fafc; stroke: #cbd5e1; stroke-width: 1.25; stroke-dasharray: 4 4; }
    .wf-chip { fill: #f8fafc; stroke: #e2e8f0; }
    .wf-chip-key { font-size: 11px; fill: #64748b; }
    .wf-rule { stroke: #eef2f6; }
    .wf-verdict { font-size: 12.5px; fill: #475569; }
    .wf-mark--ok { fill: #10b981; } .wf-mark--back { fill: #f59e0b; } .wf-mark--plain { fill: #cbd5e1; }
    .wf-line { fill: none; stroke: #a8b4c4; stroke-width: 1.25; stroke-dasharray: 4 4; animation: wf-ants 1.1s linear infinite; }
    .wf-line--back { stroke: #e0a458; animation-duration: 1.5s; }
    .wf-head { fill: #a8b4c4; } .wf-head--back { fill: #e0a458; }
    .wf-packet { fill: #05945f; stroke: #fff; stroke-width: 2; animation: wf-travel linear infinite; }
    .wf-pill { fill: #fafafa; } .wf-pill-text { font-size: 12px; fill: #64748b; }
    .wf-done { fill: #05945f; }
    .wf-halo { fill: #05945f; opacity: 0.12; transform-box: fill-box; transform-origin: center; animation: wf-halo 2.4s ease-in-out infinite; }
    .wf-tick { fill: none; stroke: #fff; stroke-width: 2.25; stroke-linecap: round; stroke-linejoin: round; }
    .wf-done-label { font-family: 'Space Grotesk', 'Inter', sans-serif; font-size: 13px; font-weight: 500; fill: #0f172a; }
    .is-paused .wf * { animation-play-state: paused; }
    @keyframes wf-ants { to { stroke-dashoffset: -8; } }
    @keyframes wf-travel { from { offset-distance: 0%; } to { offset-distance: 100%; } }
    @keyframes wf-halo { 50% { transform: scale(1.15); opacity: 0.06; } }
    @media (prefers-reduced-motion: reduce) { .wf * { animation: none; } .wf-packet, .wf-button.wf-pause { display: none; } }`;
  const PAGE_CSS = `
    .wf-figure { position: relative; left: 50%; margin-top: 3rem; transform: translateX(-50%); }
    .wf-buttons { display: flex; align-items: center; justify-content: center; gap: 0.5rem; margin-top: 1.5rem; }
    .wf-button { display: inline-flex; align-items: center; justify-content: center; width: 1.875rem; height: 1.875rem; color: var(--text-60); background: var(--bg); border: 1px solid var(--border-light); border-radius: 9999px; cursor: pointer; transition: color 150ms ease, border-color 150ms ease; }
    .wf-button:hover { color: var(--accent); border-color: var(--accent); }
    .wf-button:disabled { opacity: 0.5; cursor: default; }
    .wf-button svg { width: 0.875rem; height: 0.875rem; }
    .wf-status { font-size: 0.8125rem; color: var(--text-60); }
    .wf-status:empty { display: none; }`;

  const escape = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const icon = (who, x, y, size) => `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24" class="wf-icon wf-${who}">${ICONS[who]}</svg>`;

  function wrap(text, limit) {
    const lines = [''];
    for (const word of text.split(' ')) {
      const last = lines[lines.length - 1];
      if (last !== '' && `${last} ${word}`.length > limit) lines.push(word);
      else lines[lines.length - 1] = last === '' ? word : `${last} ${word}`;
    }
    return lines;
  }

  const isStep = (node) => node.width < CARD;

  function measure(node) {
    if (isStep(node)) {
      const choices = (node.verdicts || []).length;
      return { verdictsY: 44, row: 32, height: 44 + choices * 32 };
    }
    const lines = wrap(node.title, 24);
    const top = 38;
    let y = top + lines.length * 20 + 6;
    const chipsY = y + 4;
    y = (node.chips || []).length > 0 ? chipsY + node.chips.length * 37 : y;
    const verdictsY = y + 6;
    const verdicts = (node.verdicts || []).length;
    return { lines, top, chipsY, verdictsY, row: 32, height: verdicts > 0 ? verdictsY + verdicts * 32 : y + 8 };
  }

  /** Places a child workflow's steps in the dashed frame under the step that runs it. */
  function placeChild(node) {
    const { child } = node;
    let y = node.y + node.size.height + FRAME_GAP + FRAME_TOP;
    child.nodes.forEach((step) => {
      Object.assign(step, { x: node.x + FRAME_PAD, y });
      y += step.size.height + CHILD_GAP;
    });
  }

  function drawChild(node, ids) {
    const { child } = node;
    const top = node.y + node.size.height + FRAME_GAP;
    const centre = node.x + CARD / 2;
    const parts = [
      `<rect x="${node.x}" y="${top}" width="${CARD}" height="${child.height}" rx="12" class="wf-frame"/>`,
      `<text x="${node.x + FRAME_PAD}" y="${top + 29}" class="wf-frame-label">Child workflow</text>`,
    ];
    child.nodes.slice(1).forEach((step, i) => {
      const above = child.nodes[i];
      parts.push(`<path d="${clear([[centre, above.y + above.size.height], [centre, step.y - 5]])}" class="wf-line" marker-end="url(#${ids}a)"/>`);
    });
    if (child.retry !== undefined) {
      const [from, to] = child.retry.map((index) => child.nodes[index]);
      const entry = to.y + to.size.height / 2;
      parts.push(`<path d="${clear([[from.x, backY(from)], [from.x - 17, backY(from)], [from.x - 17, entry], [from.x - 5, entry]])}" class="wf-line wf-line--back" marker-end="url(#${ids}b)"/>`);
    }
    return parts.join('') + child.nodes.map(drawNode).join('');
  }

  function drawNode(node) {
    const { x, y, size, width } = node;
    const parts = [];
    parts.push(`<rect x="${x}" y="${y}" width="${width}" height="${size.height}" rx="${isStep(node) ? 9 : 12}" class="wf-card"/>`);
    if (isStep(node)) {
      parts.push(icon(node.who, x + 13, y + 15, 14), `<text x="${x + 36}" y="${y + 26.5}" class="wf-step">${escape(node.title)}</text>`);
    } else {
      parts.push(icon(node.who, x + 16, y + 15, 14), `<text x="${x + 37}" y="${y + 25.5}" class="wf-who">${ROLES[node.who]}</text>`);
      size.lines.forEach((line, i) => parts.push(`<text x="${x + 16}" y="${y + size.top + 14 + i * 20}" class="wf-title">${escape(line)}</text>`));
    }
    (node.chips || []).forEach(([key, value], i) => {
      const row = y + size.chipsY + i * 37;
      parts.push(`<rect x="${x + 12}" y="${row}" width="${width - 24}" height="31" rx="6" class="wf-chip"/>`);
      parts.push(`<text x="${x + 21}" y="${row + 19.5}" class="wf-chip-key">${escape(key)}</text><text x="${x + 61}" y="${row + 19.5}" class="wf-item">${escape(value)}</text>`);
    });
    (node.verdicts || []).forEach(([kind, label], i) => {
      const row = y + size.verdictsY + i * size.row;
      const indent = isStep(node) ? 36 : 16;
      parts.push(`<path d="M${x + 1} ${row}h${width - 2}" class="wf-rule"/><text x="${x + indent}" y="${row + size.row / 2 + 4.5}" class="wf-verdict">${escape(label)}</text><circle cx="${x + width - 16}" cy="${row + size.row / 2}" r="3" class="wf-mark--${kind}"/>`);
    });
    return parts.join('');
  }

  /** Where a loop leaves its node: the "send it back" row when there is one. */
  function backY(node) {
    const index = (node.verdicts || []).findIndex(([kind]) => kind === 'back');
    return index === -1 ? node.y + node.size.height / 2 : node.y + node.size.verdictsY + (index + 0.5) * node.size.row;
  }

  const marker = (id, tone) =>
    `<marker id="${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8z" class="${tone}"/></marker>`;

  /** Rounded path through points that only turn at right angles. */
  function route(points) {
    let d = `M${points[0][0]} ${points[0][1]}`;
    for (let i = 1; i < points.length - 1; i += 1) {
      const [px, py] = points[i - 1];
      const [x, y] = points[i];
      const [nx, ny] = points[i + 1];
      const inLength = Math.abs(x - px) + Math.abs(y - py);
      const outLength = Math.abs(nx - x) + Math.abs(ny - y);
      const r = Math.min(14, inLength / 2, outLength / 2);
      d += `L${x - Math.sign(x - px) * r} ${y - Math.sign(y - py) * r}Q${x} ${y} ${x + Math.sign(nx - x) * r} ${y + Math.sign(ny - y) * r}`;
    }
    const last = points[points.length - 1];
    return `${d}L${last[0]} ${last[1]}`;
  }

  /** The same route, starting clear of the card it leaves. Routes already end clear of the one they reach. */
  function clear(points) {
    const [[x, y], [nx, ny]] = points;
    return route([[x + Math.sign(nx - x) * 5, y + Math.sign(ny - y) * 5], ...points.slice(1)]);
  }

  let serial = 0;

  function prepare(source) {
    const node = { ...source, width: source.width || CARD };
    node.size = measure(node);
    if (source.child !== undefined) {
      const nodes = source.child.nodes.map((step) => prepare({ ...step, width: CARD - 2 * FRAME_PAD }));
      const height = FRAME_TOP + nodes.reduce((sum, step) => sum + step.size.height + CHILD_GAP, 0) - CHILD_GAP + FRAME_PAD;
      node.child = { ...source.child, nodes, height };
    }
    return node;
  }

  function draw(view, options) {
    const narrow = options.narrow === true;
    const columns = view.columns.map((column) => ({ nodes: column.map(prepare) }));
    const nodes = columns.flatMap((column, index) => column.nodes.map((node) => Object.assign(node, { column: index })));
    const byId = Object.fromEntries(nodes.map((node) => [node.id, node]));
    for (const loop of view.loops || []) {
      if (byId[loop.from] === undefined || byId[loop.to] === undefined) throw new Error(`workflow-diagram: unknown step in loop ${loop.from} -> ${loop.to}`);
    }
    const loops = (view.loops || []).map((loop) => ({ ...loop, from: byId[loop.from], to: byId[loop.to] }));
    const row = narrow === false && columns.every((column) => column.nodes.length === 1);
    const parents = nodes.filter((node) => node.child !== undefined);
    const nested = parents.length > 0;
    const tallestChild = Math.max(0, ...parents.map((node) => node.child.height));
    if (narrow === false) parents.forEach((node) => { node.child.height = tallestChild; });
    const captionHeight = view.caption === undefined ? 0 : 28;
    const back = [];
    const front = [];
    const forward = [];
    const trail = [];
    const line = (points) => forward.push(points);
    let width;
    let height;
    let done;

    if (row) {
      const tallest = Math.max(...nodes.map((node) => node.size.height));
      const top = nested ? 66 : 10;
      const middle = top + tallest / 2;
      const gap = nested ? 42 : 60;
      nodes.forEach((node, i) => Object.assign(node, { x: 10 + i * (CARD + gap), y: middle - node.size.height / 2 }));
      nodes.forEach((node) => line([[node.x + CARD, middle], [node.x + CARD + gap - 6, middle]]));
      done = [nodes[nodes.length - 1].x + CARD + gap + 20, middle];
      trail.push([nodes[0].x + 20, middle], done);
      width = done[0] + 32;
      height = nested ? top + tallest + FRAME_GAP + tallestChild + 56 : top + tallest + (loops.length > 0 ? 70 : 12);
      parents.forEach(placeChild);
      loops.forEach((loop, i) => {
        const floor = top + tallest + 34 + i * 20;
        const from = loop.from.x + CARD / 2;
        const to = loop.to.x + CARD / 2;
        if (nested) {
          const ceiling = 18 + i * 20;
          back.push([[from, loop.from.y], [from, ceiling], [to, ceiling], [to, loop.to.y - 6]]);
          loop.pill = [(from + to) / 2, ceiling];
          return;
        }
        back.push([[from, loop.from.y + loop.from.size.height], [from, floor], [to, floor], [to, loop.to.y + loop.to.size.height + 6]]);
        loop.pill = [(from + to) / 2, floor];
      });
      if (view.caption !== undefined) front.push(`<text x="12" y="${top - 14}" class="wf-caption">${escape(view.caption)}</text>`);
    } else if (narrow) {
      let y = 10 + captionHeight;
      const centre = 10 + CARD / 2;
      if (view.caption !== undefined) front.push(`<text x="12" y="22" class="wf-caption">${escape(view.caption)}</text>`);
      columns.forEach((column) => {
        column.nodes.forEach((node) => {
          Object.assign(node, { x: 10, y });
          if (node.child !== undefined) {
            placeChild(node);
            y += FRAME_GAP + node.child.height;
          }
          y += node.size.height + GAP;
        });
      });
      const floorOf = (node) => node.y + node.size.height + (node.child === undefined ? 0 : FRAME_GAP + node.child.height);
      nodes.forEach((node, i) => {
        const next = nodes[i + 1];
        line([[centre, floorOf(node)], [centre, (next === undefined ? y : next.y) - 6]]);
      });
      done = [centre, y + 20];
      trail.push([centre, nodes[0].y + 10], done);
      width = 10 + CARD + 24 + Math.max(1, loops.length) * 13 + 8;
      height = y + 78;
      loops.forEach((loop, i) => {
        const lane = 10 + CARD + 22 + i * 13;
        back.push([[10 + CARD, backY(loop.from)], [lane, backY(loop.from)], [lane, loop.to.y + 26 + i * 6], [10 + CARD + 7, loop.to.y + 26 + i * 6]]);
      });
    } else {
      const lanes = columns.map(() => 0);
      const crossing = loops.filter((loop) => loop.from.column !== loop.to.column).length;
      const sky = 10 + crossing * 12 + 16;
      const top = sky + 24;
      const left = 36 + loops.filter((loop) => loop.to.column === 0 || loop.from.column === 0).length * 14;
      const columnX = (index) => left + index * (CARD + GUTTER);
      let bottom = 0;
      columns.forEach((column, index) => {
        let y = top;
        column.nodes.forEach((node) => {
          Object.assign(node, { x: columnX(index), y });
          y += node.size.height + GAP;
        });
        bottom = Math.max(bottom, y - GAP);
      });
      columns.forEach((column, index) => {
        const centre = columnX(index) + CARD / 2;
        const first = column.nodes[0];
        const last = column.nodes[column.nodes.length - 1];
        column.nodes.slice(1).forEach((node, i) => line([[centre, column.nodes[i].y + column.nodes[i].size.height], [centre, node.y - 6]]));
        trail.push([centre, first.y + 10]);
        if (index === columns.length - 1) {
          done = [centre, last.y + last.size.height + GAP + 18];
          line([[centre, last.y + last.size.height], [centre, done[1] - 24]]);
          trail.push(done);
        } else {
          const exit = last.y + last.size.height / 2;
          const lane = columnX(index) + CARD + 30;
          const next = columnX(index + 1) + CARD / 2;
          const entry = [[lane, sky + 4], [next, sky + 4], [next, top - 6]];
          line([[columnX(index) + CARD, exit], [lane, exit], ...entry]);
          trail.push([centre, exit], [lane, exit], ...entry);
        }
      });
      let skyLane = 0;
      loops.forEach((loop, i) => {
        const out = columnX(loop.from.column) - 22 - lanes[loop.from.column]++ * 14;
        const target = loop.to.y + loop.to.size.height / 2 + (i % 3) * 7;
        if (loop.from.column === loop.to.column) {
          back.push([[loop.from.x, backY(loop.from)], [out, backY(loop.from)], [out, target], [loop.to.x - 6, target]]);
          return;
        }
        const lane = columnX(loop.to.column) - 22 - lanes[loop.to.column]++ * 14;
        const over = sky - 8 - skyLane++ * 12;
        back.push([[loop.from.x, backY(loop.from)], [out, backY(loop.from)], [out, over], [lane, over], [lane, target], [loop.to.x - 6, target]]);
      });
      width = columnX(columns.length - 1) + CARD + 28;
      height = Math.max(bottom + 24, done[1] + 58);
    }

    let key = '';
    if (nested) {
      if (narrow) height += 56;
      let x = width / 2 - 178;
      key = ['human', 'agent', 'script', 'action'].map((who, i) => {
        // Two by two in the narrow layout, where four in a row would not fit.
        const left = narrow ? 34 + (i % 2) * 104 : x;
        const base = narrow && i < 2 ? height - 46 : height - 22;
        x += KEY[who].length * 6.2 + 50;
        return `${icon(who, left, base, 13)}<text x="${left + 19}" y="${base + 10.5}" class="wf-key">${KEY[who]}</text>`;
      }).join('');
    }
    const id = `wf${(serial += 1)}`;
    const travel = trail.slice(1).reduce((sum, [x, y], i) => sum + Math.abs(x - trail[i][0]) + Math.abs(y - trail[i][1]), 0);
    const packet = options.still === true ? '' : `<circle r="5" class="wf-packet" style="offset-path: path('${route(trail)}'); animation-duration: ${Math.max(6, Math.round(travel / 150))}s"/>`;
    const pills = loops.filter((loop) => loop.pill !== undefined && loop.label !== undefined).map((loop) => {
      const wide = loop.label.length * 6.4 + 24;
      return `<rect x="${loop.pill[0] - wide / 2}" y="${loop.pill[1] - 14}" width="${wide}" height="28" rx="14" class="wf-pill"/><text x="${loop.pill[0]}" y="${loop.pill[1] + 4}" text-anchor="middle" class="wf-pill-text">${escape(loop.label)}</text>`;
    });
    const body = `<defs>${marker(`${id}a`, 'wf-head')}${marker(`${id}b`, 'wf-head--back')}</defs>${front.join('')}`
      + forward.map((points) => `<path d="${clear(points)}" class="wf-line" marker-end="url(#${id}a)"/>`).join('')
      + back.map((points) => `<path d="${clear(points)}" class="wf-line wf-line--back" marker-end="url(#${id}b)"/>`).join('')
      + packet + nodes.map((node) => (node.child === undefined ? '' : drawChild(node, id)) + drawNode(node)).join('')
      + `<circle cx="${done[0]}" cy="${done[1]}" r="18" class="wf-halo"/><circle cx="${done[0]}" cy="${done[1]}" r="14" class="wf-done"/><path d="M${done[0] - 5.5} ${done[1]}l4 4 7-8" class="wf-tick"/>`
      + `<text x="${done[0]}" y="${done[1] + 36}" text-anchor="middle" class="wf-done-label">Done</text>` + pills.join('') + key;
    return { body, width: Math.ceil(width), height: Math.ceil(height) };
  }

  async function dataUrl(file) {
    const response = await fetch(new URL(file, SCRIPT_SRC));
    if (response.ok === false) throw new Error(`${file}: ${response.status}`);
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  /** The picture: the desktop layout, titled and signed. */
  async function download(spec) {
    const [inter, grotesk, mono, logo] = await Promise.all(['fonts/Inter.woff2', 'fonts/SpaceGrotesk.woff2', 'fonts/JetBrainsMono.woff2', 'logo.png'].map(dataUrl));
    const art = draw(spec.view, { still: true });
    const width = Math.max(art.width + 120, 1000);
    const height = art.height + 290;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" class="wf"><style>
      @font-face { font-family: 'Inter'; src: url('${inter}'); font-weight: 100 900; }
      @font-face { font-family: 'JetBrains Mono'; src: url('${mono}'); font-weight: 100 800; }
      @font-face { font-family: 'Space Grotesk'; src: url('${grotesk}'); font-weight: 300 700; }
      ${CSS.replace(/animation[^;]*;/g, '')}
      .wf-heading { font-family: 'Space Grotesk', sans-serif; font-size: 38px; font-weight: 700; fill: #020817; }
      .wf-sub { font-size: 18px; fill: #64748b; } .wf-brand { font-family: 'Space Grotesk', sans-serif; font-size: 26px; font-weight: 700; fill: #05945f; }</style>
      <defs><pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="12" cy="12" r="1" fill="#dbe3ec"/></pattern></defs>
      <rect width="100%" height="100%" fill="#fafafa"/><rect width="100%" height="100%" fill="url(#dots)"/><rect width="100%" height="6" fill="#05945f"/>
      <text x="60" y="84" class="wf-heading">${escape(spec.title)}</text><text x="60" y="118" class="wf-sub">${escape(spec.subtitle)}</text>
      <g transform="translate(${(width - art.width) / 2} 164)">${art.body}</g>
      <image x="60" y="${height - 76}" width="38" height="38" href="${logo}"/><text x="108" y="${height - 48}" class="wf-brand">Mediforce</text>
      <text x="${width - 60}" y="${height - 50}" text-anchor="end" class="wf-sub">mediforce.ai</text></svg>`;
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width * 2;
    canvas.height = height * 2;
    const context = canvas.getContext('2d');
    context.scale(2, 2);
    context.drawImage(image, 0, 0);
    // Safari paints embedded fonts only from the second draw.
    await new Promise((resolve) => setTimeout(resolve, 60));
    context.drawImage(image, 0, 0);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(png);
    link.download = `${spec.file}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  const glyph = (paths) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const DOWNLOAD = glyph('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>');
  const PAUSE = glyph('<path d="M9 5v14M15 5v14"/>');
  const PLAY = glyph('<path d="M7 4l13 8-13 8z"/>');

  function button(className) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = `wf-button ${className}`;
    element.face = (picture, label) => {
      element.innerHTML = picture;
      element.title = label;
      element.setAttribute('aria-label', label);
    };
    return element;
  }

  function mount(figure) {
    const spec = JSON.parse(figure.querySelector('script[type="application/json"]').textContent);
    const stage = document.createElement('div');
    const buttons = document.createElement('div');
    buttons.className = 'wf-buttons';

    const render = () => {
      const art = draw(spec.view, { narrow: NARROW.matches });
      // The nested diagram may use the page margins, so its spacing is not scaled away.
      figure.style.width = NARROW.matches ? '100%' : `min(calc(100vw - 3rem), max(100%, ${art.width}px))`;
      stage.innerHTML = `<svg class="wf" viewBox="0 0 ${art.width} ${art.height}" style="max-width: ${art.width}px" role="img" aria-label="${escape(spec.alt)}">${art.body}</svg>`;
    };

    const status = document.createElement('span');
    status.className = 'wf-status';
    status.setAttribute('role', 'status');
    const save = button('wf-save');
    save.face(DOWNLOAD, 'Download workflow image');
    save.addEventListener('click', async () => {
      save.disabled = true;
      status.textContent = 'Preparing image…';
      try {
        await download(spec);
        status.textContent = '';
      } catch (error) {
        console.error('workflow-diagram: download failed', error);
        status.textContent = 'Download failed, please try again';
      }
      save.disabled = false;
    });
    const pause = button('wf-pause');
    pause.face(PAUSE, 'Pause animation');
    pause.addEventListener('click', () => {
      if (figure.classList.toggle('is-paused')) pause.face(PLAY, 'Play animation');
      else pause.face(PAUSE, 'Pause animation');
    });
    buttons.append(pause, save, status);
    figure.append(stage, buttons);
    render();
    NARROW.addEventListener('change', render);
  }

  const style = document.createElement('style');
  style.textContent = CSS + PAGE_CSS;
  document.head.append(style);
  document.querySelectorAll('.wf-figure').forEach(mount);
})();
