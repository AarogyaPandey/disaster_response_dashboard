import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Theme = 'light' | 'dark';
export type SavedLayer = {
  id: string;
  name: string;
  kind: string;
  features: number;
  addedAt: string;
  visible: boolean;
  geojson: GeoJSON.FeatureCollection;
};
type WorkspaceValue = {
  theme: Theme;
  toggleTheme: () => void;
  layers: SavedLayer[];
  loadingLayers: boolean;
  addLayer: (layer: Omit<SavedLayer, 'id' | 'addedAt' | 'visible'>) => Promise<void>;
  setLayerVisible: (id: string, visible: boolean) => Promise<void>;
  removeLayer: (id: string) => Promise<void>;
};
const WorkspaceContext = createContext<WorkspaceValue | null>(null);
const DB_NAME = 'floodscope-preview-layers';
const STORE = 'layers';

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Cannot open local layer storage'));
  });
}

async function readAll(): Promise<SavedLayer[]> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result as SavedLayer[]);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

async function persist(layer: SavedLayer): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(layer);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted'));
    });
  } finally { db.close(); }
}

async function deletePersisted(id: string): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted'));
    });
  } finally { db.close(); }
}

function initialTheme(): Theme {
  try { return localStorage.getItem('floodscope-theme') === 'dark' ? 'dark' : 'light'; }
  catch { return 'light'; }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [layers, setLayers] = useState<SavedLayer[]>([]);
  const [loadingLayers, setLoadingLayers] = useState(true);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('floodscope-theme', theme); } catch { /* private browsing */ }
  }, [theme]);

  useEffect(() => {
    let active = true;
    readAll().then(saved => {
      if (active) setLayers(saved.sort((a, b) => b.addedAt.localeCompare(a.addedAt)));
    }).catch(() => { /* IndexedDB unavailable; current session remains usable */ })
      .finally(() => { if (active) setLoadingLayers(false); });
    return () => { active = false; };
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(value => value === 'light' ? 'dark' : 'light');
  }, []);

  const addLayer = useCallback(async (input: Omit<SavedLayer, 'id' | 'addedAt' | 'visible'>) => {
    const layer: SavedLayer = {
      ...input, id: crypto.randomUUID(), addedAt: new Date().toISOString(), visible: true
    };
    await persist(layer);
    setLayers(previous => [layer, ...previous]);
  }, []);

  const setLayerVisible = useCallback(async (id: string, visible: boolean) => {
    const current = layers.find(layer => layer.id === id);
    if (!current) return;
    const updated = { ...current, visible };
    await persist(updated);
    setLayers(previous => previous.map(layer => layer.id === id ? updated : layer));
  }, [layers]);

  const removeLayer = useCallback(async (id: string) => {
    await deletePersisted(id);
    setLayers(previous => previous.filter(layer => layer.id !== id));
  }, []);

  const value = useMemo(() => ({
    theme, toggleTheme, layers, loadingLayers, addLayer, setLayerVisible, removeLayer
  }), [theme, toggleTheme, layers, loadingLayers, addLayer, setLayerVisible, removeLayer]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
export function useWorkspace(): WorkspaceValue {
  const state = useContext(WorkspaceContext);
  if (!state) throw new Error('WorkspaceProvider missing');
  return state;
}
