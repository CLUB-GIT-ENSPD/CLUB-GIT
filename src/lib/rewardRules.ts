import type { TaskStatus } from '../types';

export function shouldAwardTaskCompletionPoints(
  currentStatus: TaskStatus,
  nextStatus: TaskStatus,
  pointsAlreadyGranted: boolean
): boolean {
  return currentStatus !== 'done' && nextStatus === 'done' && !pointsAlreadyGranted;
}
