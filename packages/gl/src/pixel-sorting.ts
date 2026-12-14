import { wgslFn } from 'three/tsl';

// Each output pixel finds its rank in one bounded run. Integer shear gives every
// sample one destination, even on diagonals. The low five bits of an entry are
// its original index, so ties stay stable and we only store keys, not colours.
// axis: vertical major axis, minor slope, sample count, pixel step.
// range: low, high, reverse, block offset. weights: one channel or luminance.
export const sortPixel = wgslFn(`
fn sortPixel(src: texture_2d<f32>, coord: vec2f, axis: vec4f, limits: vec4f, weights: vec4f) -> vec4f {
  let dims = vec2i(textureDimensions(src, 0));
  let pos = clamp(vec2i(coord * vec2f(dims)), vec2i(0), dims - 1);
  let vertical = axis.x > 0.5;
  let p = select(pos, pos.yx, vertical);
  let slope = axis.y;
  let count = i32(axis.z);
  let stride = i32(axis.w);
  let span = count * stride;
  let slot = (((p.x - i32(limits.w)) % span + span) % span) / stride;
  let start = p.x - slot * stride;
  let row = p.y - i32(round(f32(p.x) * slope));
  let original = textureLoad(src, pos, 0);
  if (original.a == 0.0) { return original; }
  var keys: array<u32, 32>;
  var used = 0;
  var rank = 0;
  for (var i = 0; i < count; i++) {
    let x = start + i * stride;
    let q = vec2i(x, row + i32(round(f32(x) * slope)));
    let xy = select(q, q.yx, vertical);
    var c = vec4f(0.0);
    if (all(xy >= vec2i(0)) && all(xy < dims)) { c = textureLoad(src, xy, 0); }
    let value = clamp(dot(vec4f(c.rgb / max(c.a, 0.000001), c.a), weights), 0.0, 1.0);
    if (c.a == 0.0 || value < limits.x || value > limits.y) {
      if (i == slot) { return original; }
      if (i > slot) { break; }
      used = 0;
      continue;
    }
    if (i == slot) { rank = used; }
    let score = select(value, 1.0 - value, limits.z > 0.5);
    let key = (u32(round(score * 65535.0)) << 5u) | u32(i);
    var j = used;
    while (j > 0) {
      if (keys[j - 1] <= key) { break; }
      keys[j] = keys[j - 1];
      j--;
    }
    keys[j] = key;
    used++;
  }
  let x = start + i32(keys[rank] & 31u) * stride;
  let q = vec2i(x, row + i32(round(f32(x) * slope)));
  return textureLoad(src, select(q, q.yx, vertical), 0);
}
`);
