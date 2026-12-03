import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { canPickFolder, filesFS, forgetHandle, handleFS, hasPermission, pickFolder, recallHandle, rememberHandle, type BundleFS } from './fs';
import { loadBundle, watchSignature } from './load';
import { GraphFS, listBundles } from './graphfs';
import { DeltaWatcher } from './delta';
import { useOps } from '../ui/ctx';
import { config } from '../config';
import type { Bundle } from './types';

/** The company library that holds the bundles. The cloud source reads and writes it through the shared Graph client. */
export const LIBRARY_NAME = 'Engineering Bundles';
export type Source = 'cloud' | 'local';
export type Notice = { kind: 'updated'; paths: string[] } | null;

const SOURCE_KEY = 'bh-eng-source', BUNDLE_KEY = 'bh-eng-bundle';
// Only a name is remembered (the chosen source and bundle). No file content is stored in the browser.
const pref = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

export type Phase = 'idle' | 'loading' | 'ready' | 'error' | 'needs-permission';
export interface Session {
  phase: Phase; fs: BundleFS | null; bundle: Bundle | null; error: string | null; folderName: string | null;
  canPick: boolean;
  /** Where bundles come from: the company library (default) or a local folder (development and offline). */
  source: Source;
  bundles: string[];
  bundleName: string | null;
  /** Set when the library changed outside this tab. "Load changes" is `reload`. */
  notice: Notice;
  selectBundle: (name: string) => Promise<void>;
  useCloud: () => Promise<void>;
  useLocal: () => Promise<void>;
  dismissNotice: () => void;
  openFolder: () => Promise<void>;
  openFiles: (files: File[]) => Promise<void>;
  reconnect: () => Promise<void>;
  reload: () => Promise<void>;
  forget: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);
export const useEngineering = (): Session => {
  const v = useContext(Ctx);
  if (!v) throw new Error('EngineeringProvider missing');
  return v;
};

const POLL_MS = 3000;
const CLOUD_POLL_MS = 60_000;

/**
 * Holds the opened folder and the loaded bundle. Nothing is read, and IndexedDB is not touched,
 * until the Engineering workspace is shown for the first time (`active`).
 */
export function EngineeringProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const { store } = useOps();
  const client = store.client;
  const [s, setS] = useState<{ phase: Phase; fs: BundleFS | null; bundle: Bundle | null; error: string | null; folderName: string | null }>({ phase: 'idle', fs: null, bundle: null, error: null, folderName: null });
  const [source, setSource] = useState<Source>(() => (pref(SOURCE_KEY) === 'local' ? 'local' : 'cloud'));
  const [bundles, setBundles] = useState<string[]>([]);
  const [notice, setNotice] = useState<Notice>(null);
  const signature = useRef('');
  const pending = useRef<FileSystemDirectoryHandle | null>(null);
  const watcher = useRef<DeltaWatcher | null>(null);
  const started = useRef(false);
  /** Bumped whenever the source or bundle changes, so a slow load that was overtaken never replaces newer state. */
  const gen = useRef(0);

  const load = useCallback(async (fs: BundleFS, token = gen.current) => {
    try {
      let w: DeltaWatcher | null = null;
      if (fs instanceof GraphFS) {
        fs.refresh();
        w = new DeltaWatcher(client, fs);
        await w.poll().catch(() => []); // baseline first, so a change during the load is not missed
      }
      const bundle = await loadBundle(fs);
      if (!(fs instanceof GraphFS)) signature.current = await watchSignature(fs);
      if (token !== gen.current) return;
      watcher.current = w;
      setNotice(null);
      setS({ phase: 'ready', fs, bundle, error: null, folderName: fs.name });
    } catch (e) {
      if (token !== gen.current) return;
      setS({ phase: 'error', fs, bundle: null, error: (e as Error).message, folderName: fs.name });
    }
  }, [client]);

  const startCloud = useCallback(async (preferred: string | null) => {
    const token = ++gen.current;
    watcher.current = null;
    setNotice(null);
    setS({ phase: 'loading', fs: null, bundle: null, error: null, folderName: preferred });
    try {
      const names = await listBundles(client, config, LIBRARY_NAME);
      if (token !== gen.current) return;
      setBundles(names);
      if (names.length === 0) { setS({ phase: 'error', fs: null, bundle: null, error: `The library "${LIBRARY_NAME}" has no bundles under bundles/ yet.`, folderName: null }); return; }
      const pick = preferred && names.includes(preferred) ? preferred : names[0]!;
      setPref(BUNDLE_KEY, pick);
      await load(new GraphFS({ client, siteHostname: config.siteHostname, sitePath: config.sitePath, libraryName: LIBRARY_NAME, bundle: pick }), token);
    } catch (e) {
      if (token !== gen.current) return;
      setS({ phase: 'error', fs: null, bundle: null, error: `The library could not be read: ${(e as Error).message}`, folderName: null });
    }
  }, [client, load]);

  const recallLocal = useCallback(async () => {
    const token = ++gen.current;
    watcher.current = null; setNotice(null); setBundles([]);
    setS({ phase: 'idle', fs: null, bundle: null, error: null, folderName: null });
    const h = await recallHandle();
    if (!h || token !== gen.current) return;
    if (await hasPermission(h, false).catch(() => false)) { setS((x) => ({ ...x, phase: 'loading', folderName: h.name })); await load(handleFS(h), token); }
    else { pending.current = h; setS((x) => ({ ...x, phase: 'needs-permission', folderName: h.name })); }
  }, [load]);

  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    void (source === 'cloud' ? startCloud(pref(BUNDLE_KEY)) : recallLocal());
  }, [active, source, startCloud, recallLocal]);

  // Cloud source: the change feed is read every 60 seconds while the tab is visible, and when the window gains focus.
  const cloud = s.fs instanceof GraphFS;
  useEffect(() => {
    if (!active || s.phase !== 'ready' || !cloud) return;
    const tick = async () => {
      if (document.visibilityState !== 'visible' || !watcher.current) return;
      try { const paths = await watcher.current.poll(); if (paths.length) setNotice({ kind: 'updated', paths }); } catch { /* a failed poll is retried on the next tick */ }
    };
    const id = window.setInterval(() => void tick(), CLOUD_POLL_MS);
    window.addEventListener('focus', tick);
    return () => { window.clearInterval(id); window.removeEventListener('focus', tick); };
  }, [active, s.phase, cloud, s.fs]);

  // Poll the files the tab watches every 3 seconds while the tab is visible, and when the window gains focus.
  const fs = s.fs; const writable = !!s.fs?.writable;
  useEffect(() => {
    if (!active || s.phase !== 'ready' || !fs || !writable || cloud) return;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      try { if ((await watchSignature(fs)) !== signature.current) await load(fs); } catch { /* folder went away; the next manual reload explains */ }
    };
    const id = window.setInterval(() => void tick(), POLL_MS);
    window.addEventListener('focus', tick);
    return () => { window.clearInterval(id); window.removeEventListener('focus', tick); };
  }, [active, s.phase, fs, writable, cloud, load]);

  const api = useMemo<Session>(() => ({
    ...s, canPick: canPickFolder(), source, bundles, notice, bundleName: s.fs instanceof GraphFS ? s.fs.name : null,
    async selectBundle(name) { if (source === 'cloud') await startCloud(name); },
    async useCloud() { setSource('cloud'); setPref(SOURCE_KEY, 'cloud'); await startCloud(pref(BUNDLE_KEY)); },
    async useLocal() { setSource('local'); setPref(SOURCE_KEY, 'local'); await recallLocal(); },
    dismissNotice() { setNotice(null); },
    async openFolder() {
      try {
        const h = await pickFolder();
        setS((x) => ({ ...x, phase: 'loading', folderName: h.name }));
        await rememberHandle(h).catch(() => { /* remembering is a convenience */ });
        await load(handleFS(h));
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        setS((x) => ({ ...x, phase: 'error', error: (e as Error).message }));
      }
    },
    async openFiles(files) {
      if (files.length === 0) return;
      setS((x) => ({ ...x, phase: 'loading', folderName: files[0]?.webkitRelativePath.split('/')[0] ?? null }));
      await load(filesFS(files));
    },
    async reconnect() {
      const h = pending.current;
      if (!h) return;
      if (await hasPermission(h, true)) { pending.current = null; await load(handleFS(h)); }
      else setS((x) => ({ ...x, error: 'Permission to the folder was not granted.' }));
    },
    async reload() { if (s.fs) await load(s.fs); },
    async forget() { await forgetHandle().catch(() => undefined); gen.current++; pending.current = null; signature.current = ''; setS({ phase: 'idle', fs: null, bundle: null, error: null, folderName: null }); },
  }), [s, source, bundles, notice, load, startCloud, recallLocal]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}
