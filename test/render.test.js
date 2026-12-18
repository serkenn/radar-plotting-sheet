import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cross, len, sub, vec } from '../public/js/geometry.js';
import { buildModel, chooseRange, chooseScales, chooseSpeedScale } from '../public/js/model.js';
import { PRESETS } from '../public/js/presets.js';
import { STEPS, fitView, fullView, renderSheet, trianglePoints } from '../public/js/render.js';

const visible = (markup) => markup.replace(/<[^>]*>/g, '\n');

function sceneFor(id, method, step = STEPS.length - 1) {
  const model = buildModel(PRESETS.find((p) => p.id === id));
  const range = chooseRange(model, 'auto');
  const scene = {
    range,
    step,
    own: model.own,
    targets: model.targets.map((t) => ({ index: t.index, sol: t.sol, avoid: t.avoid, active: t.index === 0 })),
    loose: [],
    multi: model.targets.length > 1,
    method,
    knotsPerMile: chooseSpeedScale(model, range),
  };
  return { model, range, scene };
}

const draw = (id, method, step, size = 900) => {
  const { range, scene } = sceneFor(id, method, step);
  return renderSheet(fullView(size, size, range), scene);
};

test('distance-vector method draws the triangle at the first plot', () => {
  const seen = visible(draw('crossing', 'distance'));
  assert.ok(seen.includes('\ne\n'), 'point e is labelled');
  assert.ok(!seen.includes('転移'));
});

test('speed-vector method draws the triangle from the centre with the relative motion transferred', () => {
  const markup = draw('crossing', 'speed');
  const seen = visible(markup);
  for (const text of ['自船 040°・15.0kn', '相対（転移）269.5°・30.1kn', '新しい相対（転移）', '新針路 097.5°', '新針路 303.4°', '新速力 3.6kn']) {
    assert.ok(seen.includes(text), text);
  }
  assert.ok(!seen.includes('\ne\n'), 'there is no point e in this method');
  // one pair of single marks (relative motion) and one pair of double marks (new relative motion)
  assert.equal((markup.match(/class="ln thin rel" d="M/g) ?? []).length, 2);
  assert.equal((markup.match(/class="ln thin avoid" d="M/g) ?? []).length, 4);
});

test('earlier steps do not show the triangle or the avoidance construction', () => {
  const seen = visible(draw('crossing', 'speed', STEPS.indexOf('cpa')));
  assert.ok(!seen.includes('転移'));
  assert.ok(!seen.includes('新針路'));
  const triangle = visible(draw('crossing', 'speed', STEPS.indexOf('triangle')));
  assert.ok(triangle.includes('相対（転移）'));
  assert.ok(!triangle.includes('新針路'));
});

test('in the speed-vector triangle every new own-ship vector ends on the transferred line', () => {
  const { model, scene } = sceneFor('crossing', 'speed');
  const { sol, avoid } = model.targets[0];
  const k = scene.knotsPerMile;
  const tip = { x: sol.true.vel.x / k, y: sol.true.vel.y / k };
  const onLine = (p) => Math.abs(cross(sub(p, tip), avoid.dir)) < 1e-9;
  for (const s of avoid.courses) {
    const end = vec(s.course, sol.own.speed / k);
    assert.ok(onLine(end), `course ${s.course}`);
    assert.ok(Math.abs(len(end) - sol.own.speed / k) < 1e-9);
  }
  assert.ok(onLine(vec(sol.own.course, avoid.speed.speed / k)), 'speed-only solution');
});

test('the view of the triangle follows the drawing method', () => {
  const { model, scene } = sceneFor('crossing', 'speed');
  const { sol, avoid } = model.targets[0];
  const atPlot = trianglePoints(sol, avoid);
  const atCentre = trianglePoints(sol, avoid, 'speed', scene.knotsPerMile);
  assert.ok(atPlot.every((p) => len(p) > 5), 'the distance triangle lies out by the plots');
  assert.ok(atCentre.some((p) => len(p) === 0), 'the speed triangle starts at the centre');
});

test('slowing down in the speed-vector method', () => {
  const seen = visible(draw('slow-down', 'speed'));
  assert.ok(seen.includes('新速力 7.7kn'));
  assert.ok(!seen.includes('新針路'));
});

test('a separate vector scale puts knots on the rings, with units on both sets of figures', () => {
  const withVectors = visible(draw('crossing', 'speed'));
  // 12 mile sheet at one mile = two knots: the outer ring reads 24 kn, the 6 mile ring 12 kn
  for (const label of ['4kn', '12kn', '24kn', '12海里']) assert.ok(withVectors.includes(`\n${label}\n`), label);
  assert.ok(!/\n\d+kn\n/.test(visible(draw('crossing', 'speed', STEPS.indexOf('cpa')))), 'no knots before the triangle');
  assert.ok(!visible(draw('crossing', 'distance')).includes('24kn'), 'no knots in the distance-vector method');
});

test('with one shared scale the rings carry a single set of figures', () => {
  const { model } = sceneFor('crossing', 'speed');
  const { range, knotsPerMile } = chooseScales(model, 'auto', 'speed', 'auto');
  assert.deepEqual({ range, knotsPerMile }, { range: 24, knotsPerMile: 1 });
  const { scene } = sceneFor('crossing', 'speed');
  const seen = visible(renderSheet(fullView(900, 900, range), { ...scene, range, knotsPerMile }));
  assert.ok(seen.includes('\n24\n'), 'outer ring reads 24');
  assert.ok(!/\n\d+(\.\d+)?(kn|海里)\n/.test(seen), 'no second set of ring figures');
  assert.ok(seen.includes('自船 040°・15.0kn'));
});

test('the picture makes room for vectors that run past the last ring', () => {
  const plain = fullView(800, 800, 12);
  assert.deepEqual([plain.cx, plain.cy, plain.reach], [0, 0, 12]);
  assert.equal(fullView(800, 800, 12, [{ x: 3, y: -5 }]).ppm, plain.ppm, 'tips inside the sheet change nothing');
  // a tip 6 miles past the ring to the north: the picture grows by 6 miles and moves 3 miles north
  const moved = fullView(800, 800, 12, [{ x: 0, y: 18 }]);
  assert.deepEqual([moved.cx, moved.cy, moved.reach], [0, 3, 15]);
  assert.ok(Math.abs(moved.ppm - (plain.ppm * 12) / 15) < 1e-9);
});

test('the triangle-only view carries its speed rings out as far as the vectors', () => {
  const { model, scene } = sceneFor('crossing', 'speed');
  const fixed = chooseScales(model, '12', 'speed', 'auto'); // 12 mile sheet, target at 23 knots
  assert.deepEqual(fixed, { range: 12, knotsPerMile: 1 });
  const seen = visible(
    renderSheet(fullView(600, 600, 12, [{ x: 0, y: 25 }]), { ...scene, range: 12, knotsPerMile: 1, extent: 25, detail: true }),
  );
  assert.ok(seen.includes('\n24kn\n'), 'rings beyond the range are figured too');
});

const single = (own, plots, avoid) => ({
  own,
  targets: [{ obs: plots.map(([time, bearing, range]) => ({ time, bearing, range })), avoid: { on: true, side: 'auto', ...avoid } }],
});

function sceneOf(state, method = 'distance') {
  const model = buildModel(state);
  const range = chooseRange(model, 'auto');
  const scene = {
    range,
    step: STEPS.length - 1,
    own: model.own,
    targets: model.targets.map((t) => ({ index: t.index, sol: t.sol, avoid: t.avoid, active: t.index === 0 })),
    loose: [],
    multi: false,
    method,
    knotsPerMile: chooseSpeedScale(model, range),
  };
  return { model, range, scene, front: model.targets[0] };
}

test('the enlarged triangle keeps its labels at the avoidance step', () => {
  // Fitted to the whole circle of own ship's run, the triangle itself is small in this view.
  const { scene, front } = sceneOf(
    single({ course: '090', speed: '14' }, [['1000', '150', '11'], ['1006', '149', '9']], { time: '1012', mode: 'cpa', dist: '3' }),
  );
  const view = fitView(370, 370, trianglePoints(front.sol, front.avoid, 'distance', 1), 74);
  const seen = visible(renderSheet(view, { ...scene, detail: true }));
  for (const text of ['自船 090°・14.0kn', '他船 016.5°・18.9kn', '新針路 140°', '新針路 025.6°', '新速力 7.6kn']) {
    assert.ok(seen.includes(text), `enlarged view should carry "${text}"`);
  }
});

test('a far-fetched new speed does not shrink the enlarged triangle', () => {
  const state = structuredClone(PRESETS.find((p) => p.id === 'crossing'));
  state.targets[0].avoid.side = 'opposite';
  const { sol, avoid } = buildModel(state).targets[0];
  // the view stops at 2.5 times the longer of the two vectors
  const cap = 2.5 * Math.max(sol.own.speed, sol.true.speed);
  assert.ok(avoid.speed.speed > cap, 'the speed change asked for is out of reach');
  for (const method of ['distance', 'speed']) {
    const points = trianglePoints(sol, avoid, method, 1);
    const start = method === 'speed' ? { x: 0, y: 0 } : sol.e;
    const unitRun = method === 'speed' ? 1 : sol.hours;
    const furthest = Math.max(...points.map((p) => len(sub(p, start))));
    assert.ok(furthest <= cap * unitRun + 1e-9, `${method}: the view stops at the cap`);
    // the mark itself lies beyond the picture, so its label is not drawn as a scrap at the edge
    const { scene } = sceneOf(state, method);
    const seen = visible(renderSheet(fitView(370, 370, points, 74), { ...scene, detail: true }));
    assert.ok(!seen.includes('新速力'), `${method}: no label for a mark outside the picture`);
  }
});

test('with own ship stopped the new speed is still inside the enlarged view', () => {
  // No course change can help a ship that is not moving; the answer is a speed.
  const state = single({ course: '000', speed: '0' }, [['1000', '090', '6'], ['1006', '090', '5']], { time: '1012', mode: 'cpa', dist: '3', side: 'opposite' });
  for (const method of ['distance', 'speed']) {
    const { scene, front } = sceneOf(state, method);
    assert.ok(front.avoid.ok);
    assert.equal(front.avoid.courses.length, 0);
    assert.ok(front.avoid.speed.speed > 5 && front.avoid.speed.speed < 2.5 * front.sol.true.speed);
    const view = fitView(370, 370, trianglePoints(front.sol, front.avoid, method, 1), 74);
    const markup = renderSheet(view, { ...scene, detail: true });
    // the new-speed mark is the hollow ring of this radius (the action point has a larger one)
    const radius = method === 'speed' ? '4' : '3.6';
    const mark = markup.match(new RegExp(`<circle class="ln hollow avoid" cx="([\\d.-]+)" cy="([\\d.-]+)" r="${radius}"/>`));
    assert.ok(mark, `${method}: the new-speed mark is drawn`);
    const [x, y] = [Number(mark[1]), Number(mark[2])];
    assert.ok(x >= 0 && x <= 370 && y >= 0 && y <= 370, `${method}: the mark is inside the picture (${x}, ${y})`);
  }
});

test('a bow crossing that no speed change can produce shows no DCPA', () => {
  const { scene, range, front } = sceneOf(
    single({ course: '000', speed: '10' }, [['1000', '040', '3'], ['1006', '042', '2.5']], { time: '1012', mode: 'bow', dist: '6' }),
  );
  assert.ok(front.avoid.ok);
  assert.equal(front.avoid.speed, null);
  const seen = visible(renderSheet(fullView(900, 900, range), scene));
  assert.ok(seen.includes('船首方向 6海里'), 'the wanted crossing point is still drawn');
  assert.ok(!/DCPA \d/.test(seen), 'no DCPA of a line that cannot be produced');
  // with a speed change that works, the DCPA is there
  const works = sceneOf(PRESETS.find((p) => p.id === 'slow-down'));
  assert.ok(works.front.avoid.speed);
  assert.ok(/DCPA \d/.test(visible(renderSheet(fullView(900, 900, works.range), works.scene))));
});

test('figures on the speed rings keep apart when the range is small', () => {
  const state = PRESETS.find((p) => p.id === 'crossing');
  const model = buildModel(state);
  const { sol, avoid } = model.targets[0];
  const scene = {
    range: 3,
    step: STEPS.length - 1,
    own: model.own,
    targets: model.targets.map((t) => ({ index: t.index, sol: t.sol, avoid: t.avoid, active: true })),
    loose: [],
    multi: false,
    method: 'speed',
    knotsPerMile: 1,
    extent: 35,
    detail: true,
  };
  const view = fitView(370, 370, trianglePoints(sol, avoid, 'speed', 1), 74);
  const figures = visible(renderSheet(view, scene)).split('\n').filter((text) => /^\d+(\.\d+)?kn$/.test(text));
  assert.ok(figures.length >= 3, 'the rings are still figured');
  const values = figures.map((text) => Number.parseFloat(text)).sort((a, b) => a - b);
  const gaps = values.slice(1).map((value, i) => (value - values[i]) * view.ppm);
  assert.ok(Math.min(...gaps) >= 14 - 1e-6, `figured rings are at least 14 px apart (${Math.min(...gaps).toFixed(1)})`);
});
