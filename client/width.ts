// dx is measured from the initial press. Dragging left grows the right pane.
export function chatWidth(container: number, start?: number, dx = 0) {
  const initial = start ?? Math.min(560, Math.max(420, Math.round(container * 0.28)));
  const limit = Math.min(960, Math.floor(container * 0.6));
  return Math.max(340, Math.min(limit, Math.round(initial - dx)));
}
