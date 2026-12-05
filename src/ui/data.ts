import { GraphRepo } from '../crm/graph/graphRepo';
import { CRM_PEOPLE } from '../crm/schema';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOps } from './ctx';
import type { Decoded } from '../graph/codec';
import type { Task } from '../domain/types';
import { addDays, etToday, mondayOf } from '../domain/time';
import { DONE_WINDOW_DAYS } from '../domain/board';
import { READY_COLUMNS, v2State, type V2State } from '../domain/v2';
import { useBoardOptional } from './board/context';
import { indexedDbCacheStore, loadCache, saveCache, type CachedRecord } from '../data/cache';
import { APP_VERSION } from '../appVersion';
import { validateTransition } from '../domain/tasks';
import { closeTask } from '../domain/closeTask';
import { useOutreachOffer } from './outreach';
import type { LogEntry } from '../reminders/rules';

export type TaskItem = Decoded<Task>;

// ---- Browser cache for first paint (docs/PLAN-v2.md section 5.2). Restricted records never reach it; it is cleared on sign-out. ----
const cacheStore = indexedDbCacheStore();
const toSave: { account: string; collections: Record<string, CachedRecord[]>; timer?: ReturnType<typeof setTimeout> } = { account: '', collections: {} };

/** Remember a list for the next visit. Saved together with the other lists after half a second. */
function remember(account: string, name: string, rows: CachedRecord[]) {
  if (toSave.account !== account) { toSave.account = account; toSave.collections = {}; }
  toSave.collections[name] = rows;
  clearTimeout(toSave.timer);
  toSave.timer = setTimeout(() => { void saveCache(cacheStore, { account, version: APP_VERSION, now: new Date(), collections: { ...toSave.collections } }); }, 500);
}

/** What the last visit saved, to show at once while the real data loads. */
function useSeed<T>(name: string): T | undefined {
  const { account } = useOps();
  const key = account.username.toLowerCase();
  const q = useQuery({
    queryKey: ['cache-seed', key], staleTime: Infinity, gcTime: Infinity,
    queryFn: async () => (await loadCache(cacheStore, { account: key, version: APP_VERSION, now: new Date() }))?.collections ?? null,
  });
  return q.data?.[name] as T | undefined;
}

const FIVE_MIN = 5 * 60 * 1000;

/** Re-render each minute so "today" and quiet hours stay current while the app is open. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function useTasks() {
  const { store, account } = useOps();
  const today = etToday(useNow());
  const seed = useSeed<TaskItem[]>('tasks');
  return useQuery({
    queryKey: ['tasks', today],
    refetchInterval: FIVE_MIN,
    refetchIntervalInBackground: false,
    placeholderData: seed,
    queryFn: async () => {
      const [open, done] = await Promise.all([
        store.items<Task>('Tasks', { filter: "fields/Status ne 'Done' and fields/Status ne 'Dropped'" }),
        store.items<Task>('Tasks', { filter: `fields/CompletedAt ge '${addDays(today, -DONE_WINDOW_DAYS)}T00:00:00Z'` }),
      ]);
      const byId = new Map<number, TaskItem>();
      for (const t of [...open, ...done]) byId.set(t.id, t);
      const all = [...byId.values()];
      remember(account.username.toLowerCase(), 'tasks', all as unknown as CachedRecord[]);
      return all;
    },
  });
}

/** Titles of a lookup target list, for link pickers. */
export function useLookup(list: 'Milestones' | 'KeyResults' | 'Applications' | 'CRM People') {
  const { store } = useOps();
  return useQuery({
    queryKey: ['lookup', list], staleTime: 60_000,
    queryFn: async (): Promise<{ id: number; Title: string }[]> => {
      if (list === 'CRM People') return (await new GraphRepo(store).listAll(CRM_PEOPLE)).map((r) => ({ id: r.id, Title: String(r.fields.Title ?? '') }));
      return store.items<{ Title: string }>(list);
    },
  });
}

/** Whether the lists carry the v2 columns and the migration has been recorded. Until then the old board stays. */
export function useV2Ready() {
  const { store, account } = useOps();
  const seed = useSeed<V2State[]>('v2ready');
  return useQuery<V2State>({
    queryKey: ['v2ready'],
    staleTime: 60_000,
    placeholderData: seed?.[0],
    queryFn: async () => {
      const have = await Promise.all(READY_COLUMNS.map((c) => store.hasColumn('Tasks', c)));
      const state = have.includes(false) ? v2State(false, false) : v2State(true, (await store.items<{ Key?: string }>('Settings', { filter: "fields/Key eq 'migrationV2'" })).length > 0);
      remember(account.username.toLowerCase(), 'v2ready', [state as unknown as CachedRecord]);
      return state;
    },
  });
}

export interface Workstream { id: number; name: string; color?: string }
/** Active workstreams: the Labels facet "Workstream", in the order the founders set. */
export function useWorkstreams(enabled = true) {
  const { store, account } = useOps();
  const seed = useSeed<Workstream[]>('workstreams');
  return useQuery({
    queryKey: ['workstreams'],
    enabled,
    staleTime: 60_000,
    placeholderData: seed,
    queryFn: async (): Promise<Workstream[]> => {
      const rows = await store.items<{ Title: string; Value?: string; Color?: string; SortOrder?: number; Active?: boolean; Sensitivity?: string }>('Labels', { filter: "fields/Facet eq 'Workstream'" });
      const list = rows.filter((r) => r.Active !== false).sort((a, b) => (a.SortOrder ?? 999) - (b.SortOrder ?? 999) || a.id - b.id).map((r) => ({ id: r.id, name: r.Value ?? r.Title, color: r.Color }));
      const restricted = new Set(rows.filter((r) => r.Sensitivity === 'restricted').map((r) => r.id));
      remember(account.username.toLowerCase(), 'workstreams', list.filter((w) => !restricted.has(w.id)) as unknown as CachedRecord[]);
      return list;
    },
  });
}

export interface Settings { todayCap: number; sendInternalDigests: boolean }
const DEFAULTS: Settings = { todayCap: 7, sendInternalDigests: false };

export function useSettings() {
  const { store } = useOps();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => store.items<{ Key?: string; ValueJson?: string }>('Settings') });
  const raw = new Map((q.data ?? []).map((i) => [i.Key, i]));
  const read = <K extends keyof Settings>(k: K): Settings[K] => {
    try { const v = raw.get(k)?.ValueJson; return v === undefined ? DEFAULTS[k] : (JSON.parse(v) as Settings[K]); } catch { return DEFAULTS[k]; }
  };
  return { settings: { todayCap: read('todayCap'), sendInternalDigests: read('sendInternalDigests') } as Settings, loading: q.isLoading, raw };
}

export function useSaveSetting() {
  const { store } = useOps();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { key: keyof Settings; value: unknown; existingId?: number }) => {
      const fields = { Title: a.key, Key: a.key, ValueJson: JSON.stringify(a.value), Scope: 'global' };
      if (a.existingId) await store.update('Settings', a.existingId, fields);
      else await store.create('Settings', fields);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['settings'] }),
  });
}

export function useReminderLog() {
  const { store, founder } = useOps();
  const today = etToday(useNow());
  return useQuery({
    queryKey: ['reminderlog', today, founder],
    refetchInterval: FIVE_MIN,
    queryFn: async () => {
      const rows = await store.items<{ RecordKey?: string; Trigger?: string; Day?: string; Channel?: 'app' | 'digest'; SnoozedUntil?: string; Founder?: string }>('ReminderLog', { filter: `fields/Day ge '${today}T00:00:00Z'` });
      return rows.filter((r) => r.Founder === founder && r.Day === today).map((r): LogEntry => ({ RecordKey: r.RecordKey ?? '', Trigger: r.Trigger ?? '', Day: r.Day ?? today, Channel: r.Channel ?? 'app', SnoozedUntil: r.SnoozedUntil }));
    },
  });
}

export function useTaskActions() {
  const { store, founder } = useOps();
  const qc = useQueryClient();
  const board = useBoardOptional();
  const offerOutreach = useOutreachOffer();
  const refresh = () => qc.invalidateQueries({ queryKey: ['tasks'] });
  const now = () => new Date();
  return {
    save: useMutation({
      mutationFn: async (a: { id: number | null; before?: Task; fields: Partial<Task> }) => {
        if (a.id === null) {
          if (board?.ready) await board.createCard({ Owner: founder, ...a.fields });
          else await store.create('Tasks', { Source: 'manual', Owner: founder, Status: 'Inbox', ...a.fields });
        } else {
          // Only a founder closes a card, and only through `complete` below (closeTask records who).
          if (a.fields.Status === 'Done' && a.before?.Status !== 'Done') throw new Error('Only a founder can mark a card done. Please use Mark done.');
          if (a.fields.Status && a.before && a.fields.Status !== a.before.Status) {
            const v = validateTransition({ ...a.before, ...a.fields, Status: a.before.Status } as Task, a.fields.Status);
            if (!v.ok) throw new Error(v.reason);
          }
          if (board?.ready && a.before) board.patchCard(a.before as TaskItem, a.fields as Record<string, unknown>);
          else await store.update('Tasks', a.id, a.fields);
        }
      },
      onSuccess: refresh,
    }),
    complete: useMutation({
      mutationFn: async (a: { task: Task & { id: number }; outcome?: string }) => {
        if (board?.ready) { board.closeCard(a.task as TaskItem, a.outcome); return; }
        const c = closeTask(a.task, founder, etToday(now()), now().toISOString(), a.outcome);
        // ClosedBy exists only after provisioning has run (docs/PLAN-v2.md section 6); until then closing works as before.
        const update = { ...c.update };
        if (!(await store.hasColumn('Tasks', 'ClosedBy'))) delete update.ClosedBy;
        await store.update('Tasks', a.task.id, update);
        if (c.next) await store.create('Tasks', c.next);
      },
      onSuccess: (_r, a) => { void refresh(); if (!board?.ready) void offerOutreach(a.task); }, // the board offers it itself when it closes a card
    }),
    snooze: useMutation({
      mutationFn: async (a: { list: string; recordId: number; trigger: string; until: string }) => {
        await store.create('ReminderLog', { Title: `${a.list}:${a.recordId}`, RecordKey: `${a.list}:${a.recordId}`, Trigger: a.trigger, Day: etToday(now()), Channel: 'app', SnoozedUntil: a.until, Founder: founder });
      },
      onSuccess: () => qc.invalidateQueries({ queryKey: ['reminderlog'] }),
    }),
  };
}

export const weekEnd = (today: string) => addDays(mondayOf(today), 6);

/** Generic list reader for the smaller lists (they stay far under the view threshold). */
export function useItems<T>(list: string, filter?: string, enabled = true) {
  const { store } = useOps();
  return useQuery({ queryKey: ['items', list, filter ?? ''], enabled, staleTime: 15_000, queryFn: () => store.items<T>(list, { filter }) });
}

export function useWrite() {
  const { store } = useOps();
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['items'] }), qc.invalidateQueries({ queryKey: ['tasks'] }), qc.invalidateQueries({ queryKey: ['lookup'] }), qc.invalidateQueries({ queryKey: ['nav'] }), qc.invalidateQueries({ queryKey: ['workstreams'] })]);
  return {
    create: async <T,>(list: string, fields: Record<string, unknown>) => { const r = await store.create<T>(list, fields); await refresh(); return r; },
    update: async (list: string, id: number, fields: Record<string, unknown>) => { await store.update(list, id, fields); await refresh(); },
  };
}

/** Open tasks plus done tasks, so milestone progress is complete. */
export function useAllTasksForProgress() {
  const open = useTasks();
  const done = useItems<Task>('Tasks', "fields/Status eq 'Done'");
  const byId = new Map<number, TaskItem>();
  for (const t of [...(open.data ?? []), ...(done.data ?? [])]) byId.set(t.id, t);
  return { tasks: [...byId.values()], loading: open.isLoading || done.isLoading };
}
