type Box = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };

const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/** Where the segment from the center of `box` towards `to` leaves the box. */
function border(box: Box, to: Point): Point {
  const c = center(box);
  const [dx, dy] = [to.x - c.x, to.y - c.y];
  if (dx === 0 && dy === 0) return c;
  const scale = Math.min(box.width / 2 / Math.abs(dx || 1e-9), box.height / 2 / Math.abs(dy || 1e-9));
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

/** One curve from box to box. A pair that goes and returns bends to opposite sides, so both stay visible. */
export function edgeGeometry(from: Box, to: Box, returns: boolean): { path: string; labelX: number; labelY: number } {
  const [a, b] = [center(from), center(to)];
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const bend = returns ? 56 : 0;
  const control = { x: (a.x + b.x) / 2 + ((b.y - a.y) / length) * bend, y: (a.y + b.y) / 2 - ((b.x - a.x) / length) * bend };
  const [start, end] = [border(from, control), border(to, control)];
  return {
    path: `M${start.x},${start.y} Q${control.x},${control.y} ${end.x},${end.y}`,
    // Slightly outside the curve, so the label does not hide a short arrow.
    labelX: ((start.x + end.x) / 2) * 0.2 + control.x * 0.8,
    labelY: ((start.y + end.y) / 2) * 0.2 + control.y * 0.8,
  };
}
