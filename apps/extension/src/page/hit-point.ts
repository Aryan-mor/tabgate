export interface Point {
  x: number;
  y: number;
}

const POINT_FRACTIONS: readonly (readonly [number, number])[] = [
  [0.5, 0.5],
  [0.3, 0.3],
  [0.7, 0.3],
  [0.3, 0.7],
  [0.7, 0.7],
];

export const hasArea = (element: Element): boolean => {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
};

const isInViewport = ({ x, y }: Point): boolean => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (width <= 0 || height <= 0) {
    return true;
  }
  return x >= 0 && y >= 0 && x < width && y < height;
};

/** Returns an unobstructed point inside the element and viewport, trying center before inner corners. */
export const hitPoint = (element: HTMLElement): Point | undefined => {
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) {
    return undefined;
  }
  const fromPoint = typeof document.elementFromPoint === "function";
  for (const [fx, fy] of POINT_FRACTIONS) {
    const point = { x: box.left + box.width * fx, y: box.top + box.height * fy };
    if (!isInViewport(point)) {
      continue;
    }
    if (!fromPoint) {
      return point;
    }
    const target = document.elementFromPoint(point.x, point.y);
    if (target !== null && element.contains(target)) {
      return point;
    }
  }
  return undefined;
};
