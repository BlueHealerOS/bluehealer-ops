import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Comment } from '../../domain/types';
import { useOps } from '../ctx';
import { useItems } from '../data';

const when = (iso: string | undefined) => (iso ? iso.slice(0, 16).replace('T', ' ') + ' UTC' : '');
const preview = (body: string) => (body.length > 60 ? `${body.slice(0, 57)}...` : body);

/** Comment counts per task, for the badge on the card face. One small list read; comments are short and few. */
export function useCommentCounts(enabled = true): ReadonlyMap<number, number> {
  const rows = useItems<Comment>('Comments', undefined, enabled).data ?? [];
  const m = new Map<number, number>();
  for (const c of rows) if (c.TaskId !== undefined) m.set(c.TaskId, (m.get(c.TaskId) ?? 0) + 1);
  return m;
}

/** Comments on a card, newest last, with a field to add one. Comments are saved at once; they do not wait for the card's Save. */
export function Comments({ taskId }: { taskId: number }) {
  const { store, founder } = useOps();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['comments', taskId], staleTime: 5_000, queryFn: () => store.items<Comment>('Comments', { filter: `fields/TaskId eq ${taskId}` }) });
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const rows = [...(q.data ?? [])].sort((a, b) => (a._created ?? '').localeCompare(b._created ?? '') || a.id - b.id);

  async function add() {
    const body = text.trim();
    if (!body) return;
    setError(undefined);
    try {
      await store.create<Comment>('Comments', { Title: preview(body), Body: body, TaskId: taskId, WrittenBy: founder });
      setText('');
      await Promise.all([qc.invalidateQueries({ queryKey: ['comments', taskId] }), qc.invalidateQueries({ queryKey: ['items', 'Comments'] })]);
    } catch (e) {
      setError((e as Error).message || 'Could not save the comment.');
    }
  }

  return (
    <section aria-label="Comments">
      <h3 className="mb-2 text-sm font-semibold">Comments{rows.length ? ` (${rows.length})` : ''}</h3>
      <div className="mb-3">
        <label className="sr-only" htmlFor="new-comment">Write a comment</label>
        <textarea id="new-comment" className="input" rows={2} placeholder="Write a comment" value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void add(); } }} />
        <div className="mt-1 flex items-center gap-2">
          <button type="button" className="btn" disabled={!text.trim()} onClick={() => void add()}>Add comment</button>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </div>
      </div>
      {q.isLoading && <p className="text-sm text-ink-muted">Loading comments</p>}
      <ul className="space-y-2" aria-label="Comment list">
        {rows.map((c) => (
          <li key={c.id} className="rounded-control bg-canvas p-2 text-sm">
            <p className="text-xs text-ink-muted">{c.WrittenBy ?? 'Someone'} · {when(c._created)}</p>
            <p className="whitespace-pre-wrap break-words">{c.Body ?? c.Title}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
