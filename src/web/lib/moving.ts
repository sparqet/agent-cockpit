/** The window being dragged over the wall. A drag does not tell what it carries until it is dropped. */
let moving: string | undefined;

export const setMoving = (key?: string) => void (moving = key);
export const movingKey = () => moving;

/** Where a window is dropped on another: beside it, or on it to put both under one feature. */
export type Side = 'before' | 'after' | 'with';
