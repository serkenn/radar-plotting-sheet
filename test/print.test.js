import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildModel, chooseRange, chooseScales, chooseSpeedScale, scaleTimeBase, vectorReach, vectorTips } from '../public/js/model.js';
import { PRESETS } from '../public/js/presets.js';
import { fmtAspectSum } from '../public/js/format.js';
import { PRINT_CONTENTS, buildPrintPages } from '../public/js/print.js';

const preset = (id) => PRESETS.find((p) => p.id === id);
const pages = (html) => html.split('<section class="page ').slice(1);
// What a reader sees: SVG coordinates and other attributes are full of digits, so they are stripped first.
const visible = (html) => html.replace(/<[^>]*>/g, '\n');
const build = (id, content, step = 5, active = 0) => {
  const model = buildModel(preset(id));
  return buildPrintPages({ model, range: chooseRange(model, 'auto'), active, step, content });
};

test('the model solves a preset and picks a range that holds every plot', () => {
  const model = buildModel(preset('crossing'));
  assert.ok(model.targets[0].sol.ok);
  assert.ok(model.targets[0].avoid.ok);
  assert.equal(chooseRange(model, 'auto'), 12);
  assert.equal(chooseRange(model, '24'), 24);
  const near = buildModel({ own: { course: '0', speed: '10' }, targets: [{ obs: [{ time: '1200', bearing: '90', range: '2.5' }, { time: '1206', bearing: '90', range: '2' }], avoid: { on: false, time: '', mode: 'cpa', dist: '', side: 'auto' } }] });
  assert.equal(chooseRange(near, 'auto'), 3);
});

test('incomplete input is reported by the model', () => {
  const state = structuredClone(preset('crossing'));
  state.targets[0].obs[1].bearing = 'x';
  assert.equal(buildModel(state).targets[0].sol.error, 'observation');
  state.targets[0].obs[1].bearing = '083.5';
  state.own.course = '';
  assert.equal(buildModel(state).targets[0].sol.error, 'own');
});

test('each choice of content gives the expected pages', () => {
  for (const [content, kinds] of Object.entries(PRINT_CONTENTS)) {
    const html = build('crossing', content);
    assert.deepEqual(pages(html).map((p) => p.slice(0, p.indexOf('"')).replace('page-', '')), kinds, content);
  }
});

test('the report prints the given values, the answers and the construction', () => {
  const html = build('crossing', 'report');
  const seen = visible(html);
  for (const text of ['040°', '1000', '085°', '083.5°', '269.5°・30.1 ノット', '0.94 海里', '1024', 'R35.', '097.5°', '303.4°', '3.6 ノット', '速力三角形の拡大図']) {
    assert.ok(seen.includes(text), `report should contain ${text}`);
  }
  assert.ok(html.includes('class="ln rel bold"'), 'relative motion line is drawn');
  assert.ok(html.includes('class="ln avoid bold"'), 'avoidance line is drawn');
});

test('the problem sheet gives the data but none of the answers', () => {
  const html = build('crossing', 'problem');
  const seen = visible(html);
  for (const text of ['040°', '1000', '085°', '083.5°', 'CPA を 3 海里にする', '計算・メモ']) {
    assert.ok(seen.includes(text), `problem sheet should contain ${text}`);
  }
  for (const answer of ['269.5°', '30.1', '0.94', '1024', 'R35.', '097.5°', '303.4°', '3.6 ノット', '298.']) {
    assert.ok(!seen.includes(answer), `problem sheet must not show ${answer}`);
  }
  assert.ok(!html.includes('class="ln rel'), 'no construction on the problem sheet');
  assert.ok(!html.includes('class="dt ink"'), 'no plotted points on the problem sheet');
});

test('the blank sheet has no data at all', () => {
  const html = build('crossing', 'blank');
  const seen = visible(html);
  for (const text of ['040°', '1000', '083.5°', '269.5°']) assert.ok(!seen.includes(text), `blank sheet must not show ${text}`);
  assert.ok(html.includes('class="blank"'));
  assert.ok(html.includes('class="ring outer"'));
});

test('a report up to an earlier step leaves the later answers empty', () => {
  const seen = visible(build('crossing', 'report', 1));
  assert.ok(seen.includes('269.5°・30.1 ノット'));
  for (const later of ['0.94 海里', 'R35.', '097.5°', '速力三角形の拡大図']) assert.ok(!seen.includes(later), `${later} belongs to a later step`);
});

test('several targets share one table', () => {
  const seen = visible(build('three-ships', 'report', 5, 1));
  for (const text of ['物標 Ⅰ', '物標 Ⅱ', '物標 Ⅲ', 'G31.5°', '速力三角形の拡大図（物標 Ⅱ）']) assert.ok(seen.includes(text), text);
});

test('the speed-vector method is carried into the printed report', () => {
  const model = buildModel(preset('crossing'));
  const range = chooseRange(model, 'auto');
  const knotsPerMile = chooseSpeedScale(model, range);
  assert.equal(knotsPerMile, 2, '23 knots on a 12 mile sheet needs one mile per two knots');
  const seen = visible(buildPrintPages({ model, range, active: 0, step: 5, content: 'report', method: 'speed', knotsPerMile }));
  for (const text of ['相対（転移）269.5°・30.1kn', '新しい相対（転移）', '新針路 097.5°', '新速力 3.6kn', '1 海里の目盛り＝2 ノット', '速力三角形だけを抜き出した図']) {
    assert.ok(seen.includes(text), text);
  }
});

test('the speed scale keeps the fastest vector on the sheet', () => {
  const slow = buildModel(preset('three-plots'));
  assert.equal(chooseSpeedScale(slow, 12), 1);
  const fast = buildModel(preset('three-ships'));
  assert.equal(chooseSpeedScale(fast, 12), 4);
  assert.equal(chooseSpeedScale(fast, 48), 1);
});

test('range and speed scale are chosen together', () => {
  const model = buildModel(preset('starboard')); // own 12 kn, target 21.1 kn, plots out to 12 miles
  // default: one scale for the whole sheet, so the range grows until the 21 knot vector fits
  assert.deepEqual(chooseScales(model, 'auto', 'speed', 'auto'), { range: 24, knotsPerMile: 1 });
  // "fit": the range follows the plots and the vectors get a scale of their own
  assert.deepEqual(chooseScales(model, 'auto', 'speed', 'fit'), { range: 12, knotsPerMile: 2 });
  assert.deepEqual(chooseScales(model, 'auto', 'speed', '2'), { range: 12, knotsPerMile: 2 });
  assert.deepEqual(chooseScales(model, 'auto', 'speed', '10'), { range: 12, knotsPerMile: 10 });
  // a range set by hand is kept, and so is the shared scale: the vectors then run past the last ring
  assert.deepEqual(chooseScales(model, '12', 'speed', 'auto'), { range: 12, knotsPerMile: 1 });
  assert.ok(vectorReach(model, 1) > 21 && vectorReach(model, 1) < 21.2);
  assert.ok(Math.abs(vectorReach(model, 2) - vectorReach(model, 1) / 2) < 1e-12);
  assert.deepEqual(chooseScales(model, '48', 'speed', 'auto'), { range: 48, knotsPerMile: 1 });
  // the distance-vector method has no speed vectors to make room for
  assert.deepEqual(chooseScales(model, 'auto', 'distance', 'auto'), { range: 12, knotsPerMile: 1 });
  // slow ships already fit: nothing changes
  assert.deepEqual(chooseScales(buildModel(preset('three-plots')), 'auto', 'speed', 'auto'), { range: 12, knotsPerMile: 1 });
  assert.equal(scaleTimeBase(1), '1 時間ぶん');
  assert.equal(scaleTimeBase(2), '30 分ぶん');
  assert.equal(scaleTimeBase(10), '6 分ぶん');
});

test('with one scale the printed report shows a single set of figures', () => {
  const model = buildModel(preset('starboard'));
  const { range, knotsPerMile } = chooseScales(model, 'auto', 'speed', 'auto');
  const html = buildPrintPages({ model, range, active: 0, step: 5, content: 'report', method: 'speed', knotsPerMile });
  const seen = visible(html);
  assert.ok(seen.includes('レンジ 24 海里（速力の矢印も同じ目盛り）'));
  assert.ok(seen.includes('位置と同じ目盛り（1 海里＝1 ノット、1 時間ぶんの距離）'));
  assert.ok(seen.includes('海里（速力の矢印はノット）'), 'the scale bar says what the vectors are measured in');
  // the sheet itself carries no second set of ring figures; only the triangle-only view reads in knots
  const [sheet, detail] = html.split('<section class="box box-detail">');
  const ringKnots = /\n\d+(\.\d+)?kn\n/; // a ring figure in knots stands alone, unlike "自船 300°・12.0kn"
  assert.ok(!ringKnots.test(visible(sheet.slice(0, sheet.indexOf('<div class="page-side">')))));
  assert.ok(visible(detail).includes('\n12kn\n'));
  assert.ok(!seen.includes('12海里'), 'nothing on the page still reads as a 12 mile sheet');
});

test('with a separate vector scale the two sets of figures carry their units', () => {
  const model = buildModel(preset('starboard'));
  const { range, knotsPerMile } = chooseScales(model, 'auto', 'speed', 'fit');
  const seen = visible(buildPrintPages({ model, range, active: 0, step: 5, content: 'report', method: 'speed', knotsPerMile }));
  assert.ok(seen.includes('レンジ 12 海里　速力の矢印は 1 海里＝2 ノット'));
  assert.ok(seen.includes('30 分ぶんの距離'));
  assert.ok(seen.includes('\n24kn\n') && seen.includes('\n12海里\n'));
});

test('a range set by hand is the scale of the whole report, vectors included', () => {
  const model = buildModel(preset('starboard'));
  const { range, knotsPerMile } = chooseScales(model, '12', 'speed', 'auto');
  const tips = vectorTips(model, knotsPerMile);
  assert.equal(tips.length, 2, 'own ship and one target');
  const html = buildPrintPages({ model, range, active: 0, step: 5, content: 'report', method: 'speed', knotsPerMile, extent: vectorReach(model, knotsPerMile), tips });
  const seen = visible(html);
  assert.ok(seen.includes('レンジ 12 海里（速力の矢印も同じ目盛り）'));
  const sheet = visible(html.slice(0, html.indexOf('<div class="page-side">')));
  // rings and scale bar stop at 12: nothing on the sheet reads 24
  assert.ok(sheet.includes('\n12\n'));
  assert.ok(!/\n(24|24kn|20kn)\n/.test(sheet), 'no figures from a 24 scale');
  assert.ok(sheet.includes('他船 035°・21.1kn'), 'the long vector is still drawn');
});

test('the aspect sum printed in the report is true', () => {
  // "016.5° −（149° + 180°）" is −312.5°: only with a full turn added does it give +47.5°.
  const kinds = new Set();
  for (const course of ['000', '090', '200', '310']) {
    for (let bearing = 10; bearing < 360; bearing += 45) {
      const state = {
        own: { course, speed: '12' },
        targets: [
          {
            obs: [
              { time: '1000', bearing: String(bearing), range: '8' },
              { time: '1006', bearing: String(bearing + 2), range: '6.5' },
            ],
            avoid: { on: false, time: '', mode: 'cpa', dist: '', side: 'auto' },
          },
        ],
      };
      const model = buildModel(state);
      const html = buildPrintPages({ model, range: chooseRange(model, 'auto'), active: 0, step: 5, content: 'report' });
      const line = visible(html).split('\n').find((text) => text.includes('180°）'));
      assert.ok(line, `aspect sum for own ${course}, bearing ${bearing}`);
      const parts = line.match(/^([\d.]+)° −（([\d.]+)° ([+−]) 180°）(?: ([+−]) 360° )?＝ ([+−])([\d.]+)°$/);
      assert.ok(parts, `aspect sum has the expected form: ${line}`);
      const [, trueCourse, lastBearing, op, turn, sign, result] = parts;
      const sum =
        Number(trueCourse) - (Number(lastBearing) + (op === '+' ? 180 : -180)) + (turn === '+' ? 360 : turn === '−' ? -360 : 0);
      assert.ok(Math.abs(sum - (sign === '+' ? 1 : -1) * Number(result)) < 0.16, `the sum holds: ${line}`);
      kinds.add(turn ?? '');
    }
  }
  assert.deepEqual([...kinds].sort(), ['', '+', '−'], 'cases with and without a full turn were all met');
});

test('a bow crossing that no speed change can produce prints no DCPA', () => {
  const state = {
    own: { course: '000', speed: '10' },
    targets: [
      {
        obs: [
          { time: '1000', bearing: '040', range: '3' },
          { time: '1006', bearing: '042', range: '2.5' },
        ],
        avoid: { on: true, time: '1012', mode: 'bow', dist: '6', side: 'auto' },
      },
    ],
  };
  const model = buildModel(state);
  assert.equal(model.targets[0].avoid.speed, null);
  const seen = visible(buildPrintPages({ model, range: chooseRange(model, 'auto'), active: 0, step: 5, content: 'report' }));
  assert.ok(seen.includes('変速 なし'));
  assert.ok(!seen.includes('変速後の DCPA'));
  assert.ok(visible(build('slow-down', 'report')).includes('変速後の DCPA'), 'a speed change that works still prints it');
});

test('the aspect sum adds up with the figures as they are printed', () => {
  const holds = (line) => {
    const parts = line.match(/^([\d.]+)° −（([\d.]+)° ([+−]) 180°）(?: ([+−]) 360° )?＝ ([+−])([\d.]+)°$/);
    assert.ok(parts, `expected form: ${line}`);
    const [, course, bearing, op, turn, sign, result] = parts;
    const sum = Number(course) - (Number(bearing) + (op === '+' ? 180 : -180)) + (turn === '+' ? 360 : turn === '−' ? -360 : 0);
    return Math.abs(sum - (sign === '+' ? 1 : -1) * Number(result)) < 0.16;
  };
  assert.equal(fmtAspectSum(16.46, 149, 47.46), '016.5° −（149° + 180°） + 360° ＝ +47.5°');
  assert.equal(fmtAspectSum(300, 60, 60), '300° −（060° + 180°）＝ +60°');
  assert.equal(fmtAspectSum(350, 200, -30), '350° −（200° − 180°） − 360° ＝ −30°');
  // a course just short of north prints as 000°: the sum must be done with 0, not with 359.998
  assert.equal(fmtAspectSum(359.998, 181.5, -1.502), '000° −（181.5° − 180°）＝ −1.5°');
  assert.equal(fmtAspectSum(359.97, 100, 79.97), '000° −（100° + 180°） + 360° ＝ +80°');
  // dead astern can come out as +180 or −180: the turn follows the result that is printed
  assert.ok(holds(fmtAspectSum(200.04, 200, -179.96)));
  assert.ok(holds(fmtAspectSum(199.96, 200, 179.96)));
  // every course against every bearing, in steps that include the awkward edges
  for (let course = 0; course < 360; course += 7.49) {
    for (let bearing = 0; bearing < 360; bearing += 11.3) {
      const reciprocal = (bearing + 180) % 360;
      let diff = (((course - reciprocal) % 360) + 360) % 360;
      if (diff > 180) diff -= 360;
      assert.ok(holds(fmtAspectSum(course, bearing, diff)), `course ${course}, bearing ${bearing}`);
    }
  }
});
