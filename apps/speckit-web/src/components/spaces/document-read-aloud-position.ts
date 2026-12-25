export const READ_ALOUD_POSITION_STORAGE_KEY = "speckit_studio_spaces_read_aloud_position";
export const READ_ALOUD_VIEWPORT_MARGIN = 12;

export interface FloatingControlPosition {
  x: number;
  y: number;
}

export interface FloatingControlSize {
  width: number;
  height: number;
}

export interface FloatingControlViewport {
  width: number;
  height: number;
}

export interface FloatingControlStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function browserFloatingControlStorage(): FloatingControlStorage | null {
  try {
    if (typeof localStorage === "undefined" || typeof localStorage.getItem !== "function") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function clampFloatingControlPosition(
  position: FloatingControlPosition,
  size: FloatingControlSize,
  viewport: FloatingControlViewport,
  margin = READ_ALOUD_VIEWPORT_MARGIN,
): FloatingControlPosition {
  const maxX = Math.max(margin, viewport.width - size.width - margin);
  const maxY = Math.max(margin, viewport.height - size.height - margin);
  return {
    x: Math.min(maxX, Math.max(margin, Math.round(position.x))),
    y: Math.min(maxY, Math.max(margin, Math.round(position.y))),
  };
}

export function readFloatingControlPosition(
  storage: FloatingControlStorage | null = browserFloatingControlStorage(),
): FloatingControlPosition | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(READ_ALOUD_POSITION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as { x?: unknown; y?: unknown };
    if (
      typeof record.x !== "number" ||
      !Number.isFinite(record.x) ||
      typeof record.y !== "number" ||
      !Number.isFinite(record.y)
    ) {
      return null;
    }
    return { x: record.x, y: record.y };
  } catch {
    return null;
  }
}

export function writeFloatingControlPosition(
  position: FloatingControlPosition,
  storage: FloatingControlStorage | null = browserFloatingControlStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(READ_ALOUD_POSITION_STORAGE_KEY, JSON.stringify(position));
  } catch {
    // Ignore storage failures; dragging still works for the current page.
  }
}

export function clearFloatingControlPosition(
  storage: FloatingControlStorage | null = browserFloatingControlStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(READ_ALOUD_POSITION_STORAGE_KEY);
  } catch {
    // Ignore storage failures while resetting the control position.
  }
}
