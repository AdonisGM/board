// Freehand strokes are smoothed with quadratic curves through the midpoints of
// consecutive points. With pressure, each piece gets its own width; round caps
// hide the joins.

export type StrokePiece = { d: string; width: number }

const mid = (ax: number, ay: number, bx: number, by: number): [number, number] => [(ax + bx) / 2, (ay + by) / 2]

export function strokePieces(points: number[], width: number, pressure?: number[]): StrokePiece[] {
  const n = points.length / 2
  const px = (i: number) => points[i * 2]
  const py = (i: number) => points[i * 2 + 1]
  const w = (i: number) => (pressure ? width * (0.35 + 0.9 * pressure[i]) : width)

  if (n < 3) return [{ d: `M${px(0)} ${py(0)}L${px(n - 1)} ${py(n - 1)}`, width: w(0) }]

  if (!pressure) {
    let d = `M${px(0)} ${py(0)}`
    for (let i = 1; i < n - 1; i++) {
      const [mx, my] = mid(px(i), py(i), px(i + 1), py(i + 1))
      d += `Q${px(i)} ${py(i)} ${mx} ${my}`
    }
    d += `L${px(n - 1)} ${py(n - 1)}`
    return [{ d, width }]
  }

  const pieces: StrokePiece[] = []
  let [sx, sy] = [px(0), py(0)]
  for (let i = 1; i < n - 1; i++) {
    const [mx, my] = mid(px(i), py(i), px(i + 1), py(i + 1))
    pieces.push({ d: `M${sx} ${sy}Q${px(i)} ${py(i)} ${mx} ${my}`, width: w(i) })
    ;[sx, sy] = [mx, my]
  }
  pieces.push({ d: `M${sx} ${sy}L${px(n - 1)} ${py(n - 1)}`, width: w(n - 1) })
  return pieces
}
