// Number formatting shared by the sheet and the result table.

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/** Bearing or course: three integer digits, one decimal only when needed ("083.5°", "300°"). */
export function fmtBearing(value) {
  if (!finite(value)) return '—';
  let rounded = Math.round(value * 10) / 10;
  if (rounded >= 360) rounded -= 360;
  const [whole, fraction] = rounded.toFixed(1).split('.');
  return `${whole.padStart(3, '0')}${fraction === '0' ? '' : `.${fraction}`}°`;
}

/** Plain angle without zero padding ("35.3°", "57°"). */
export function fmtAngle(value) {
  if (!finite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}°`;
}

/** Fixed number of decimals. */
export function fmtNum(value, digits = 1) {
  return finite(value) ? value.toFixed(digits) : '—';
}

/** "右へ57.5°" / "左へ96.6°". */
export function fmtTurn(turn) {
  if (!finite(turn)) return '—';
  if (Math.abs(turn) < 0.05) return '変針なし';
  return turn > 0 ? `右へ${fmtAngle(turn)}` : `左へ${fmtAngle(-turn)}`;
}

/** "R35.3°", "G35.5°", "0°（正船首）", "180°（正船尾）". */
export function fmtAspect(aspect) {
  if (!aspect) return '—';
  if (aspect.side === 'bow') return '0°（正船首）';
  if (aspect.side === 'stern') return '180°（正船尾）';
  return `${aspect.side}${fmtAngle(aspect.angle)}`;
}

/**
 * The aspect worked out as a sum: "016.5° −（149° + 180°） + 360° ＝ +47.5°".
 * Done as written, course −（bearing ± 180°）can come out a whole turn away from the
 * result; the turn is then written into the sum. It is chosen from the figures as they
 * are printed (a course of 359.97° prints as 000°), so that the line always adds up.
 */
export function fmtAspectSum(course, bearing, diff) {
  const tenth = (value) => Math.round(value * 10) / 10;
  const printed = (value) => (tenth(value) >= 360 ? tenth(value) - 360 : tenth(value));
  const back = bearing < 180 ? 180 : -180;
  const plain = printed(course) - (printed(bearing) + back);
  const turns = Math.round((tenth(diff) - plain) / 360);
  const turn = turns > 0 ? ' + 360° ' : turns < 0 ? ' − 360° ' : '';
  const sign = diff >= 0 ? '+' : '−';
  return `${fmtBearing(course)} −（${fmtBearing(bearing)} ${back > 0 ? '+' : '−'} 180°）${turn}＝ ${sign}${fmtAngle(Math.abs(diff))}`;
}

const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'];
export const roman = (index) => ROMAN[index] ?? String(index + 1);
