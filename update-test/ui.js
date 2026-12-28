// osascript -l JavaScript ui.js dump | has <text>... | press <name>... | click <name>... | clickrole <AXRole>
// Works on the windows of the qSpider process. `has` matches a part of any text; press and click match a whole name.
ObjC.import('CoreGraphics');
function attr(e, a) {
  try {
    const v = e.attributes.byName(a).value();
    return v === null || v === undefined ? '' : v;
  } catch {
    return '';
  }
}
function walk(e, depth, out) {
  if (depth > 25 || out.length > 600) return;
  out.push({
    e,
    depth,
    role: String(attr(e, 'AXRole')),
    texts: ['AXTitle', 'AXDescription', 'AXValue'].map((a) => String(attr(e, a))).filter(Boolean),
  });
  let kids = [];
  try {
    kids = e.uiElements();
  } catch {
    // the element is gone
  }
  for (const k of kids) walk(k, depth + 1, out);
}
function run(argv) {
  const [cmd, ...names] = argv;
  const out = [];
  for (const p of Application('System Events').processes.whose({ name: { _contains: 'spider' } })()) {
    try {
      p.frontmost = true;
    } catch {
      // not ready yet
    }
    for (const w of p.windows()) walk(w, 0, out);
  }
  if (cmd === 'dump') return out.map((x) => '  '.repeat(x.depth) + x.role + ' | ' + x.texts.join(' | ')).join('\n');
  if (cmd === 'has') return names.some((n) => out.some((x) => x.texts.some((t) => t.includes(n)))) ? 'yes' : 'no';
  const hits =
    cmd === 'clickrole'
      ? out.filter((x) => x.role === names[0])
      : out.filter((x) => x.texts.some((t) => names.includes(t.trim())));
  if (!hits.length) return 'no';
  const hit = hits[hits.length - 1];
  if (cmd === 'press') {
    hit.e.actions.byName('AXPress').perform();
    return 'yes';
  }
  const [x, y] = attr(hit.e, 'AXPosition');
  const [w, h] = attr(hit.e, 'AXSize');
  const at = $.CGPointMake(x + w / 2, y + h / 2);
  for (const type of [5, 1, 2]) {
    $.CGEventPost(0, $.CGEventCreateMouseEvent($(), type, at, 0));
    delay(0.12);
  }
  return 'yes';
}
