import { createContext, useContext } from 'react';
import type { QueueSnapshot } from '../../data/writeQueue';
import type { Task } from '../../domain/types';
import type { BoardColumn } from '../../domain/board';
import type { TaskItem } from '../data';

export type MoveResult = { ok: true } | { ok: false; reason: string };

export interface BoardApi {
  /** True when the lists carry the v2 columns and the migration has been recorded. */
  ready: boolean;
  /** Saved or waiting cards, for the "not saved" marker and the count. */
  queue: QueueSnapshot;
  /** Edit a card: the screen changes at once and SharePoint is written in the background. */
  patchCard: (task: TaskItem, patch: Partial<Task> & Record<string, unknown>) => void;
  /** Changes a card's status or workstream (the patch) and places it among the cards of its new column in the Status and Workstreams views. */
  regroupCard: (task: TaskItem, patch: Partial<Task> & Record<string, unknown>, index: number, columnCards: readonly TaskItem[]) => void;
  /** Drop a card into a column at a position. `columnCards` are the cards now in that column, in order. Dropping into Done closes the card. */
  moveCard: (task: TaskItem, to: BoardColumn, index: number, columnCards: readonly TaskItem[]) => MoveResult;
  /** A founder closes a card. Shows an Undo for ten seconds. */
  closeCard: (task: TaskItem, outcome?: string) => void;
  /** Add a card at the end of a column. */
  createCard: (fields: Partial<Task> & Record<string, unknown>, column?: BoardColumn, columnCards?: readonly TaskItem[]) => Promise<TaskItem>;
  retry: (id: number) => void;
  retryAll: () => void;
  resolveConflict: (id: number, choice: 'theirs' | 'mine') => void;
}

export const BoardContext = createContext<BoardApi | null>(null);

export function useBoard(): BoardApi {
  const v = useContext(BoardContext);
  if (!v) throw new Error('BoardContext missing');
  return v;
}
export const useBoardOptional = (): BoardApi | null => useContext(BoardContext);
