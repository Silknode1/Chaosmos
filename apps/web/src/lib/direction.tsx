'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export const DIRECTIONS = [
  {
    id: 'aetherops',
    name: 'AetherOps Control Room',
    tagline: 'Screenshot-faithful operations room — default',
    summary: 'High-level routing ribbons, approval queue, cost pulse and agent health. Built for glanceable situational awareness.',
  },
  {
    id: 'forge',
    name: 'Forge Workspace',
    tagline: 'Developer-dense agent workspace',
    summary: 'Split per-agent event consoles, run ledger, diff and test inspectors. Built for babysitting fewer terminals.',
  },
  {
    id: 'synapse',
    name: 'Synapse Explorer',
    tagline: 'Relationship / causal graph lens',
    summary: 'Hosts, agents, runs and artifacts as one constellation. Built for answering “what touched what?”.',
  },
] as const;

export type DirectionId = (typeof DIRECTIONS)[number]['id'];
const KEY = 'chaosmos.direction';

const Ctx = createContext<{ direction: DirectionId; setDirection: (d: DirectionId) => void }>({ direction: 'aetherops', setDirection: () => {} });

function readStored(): DirectionId {
  try {
    const url = new URL(window.location.href).searchParams.get('direction');
    const v = url ?? window.localStorage.getItem(KEY);
    if (v === 'forge' || v === 'synapse' || v === 'aetherops') return v;
  } catch {
    /* storage may be unavailable */
  }
  return 'aetherops';
}

export function DirectionProvider({ children }: { children: ReactNode }) {
  const [direction, setState] = useState<DirectionId>('aetherops');
  useEffect(() => {
    const d = readStored();
    setState(d);
    document.documentElement.dataset.direction = d;
  }, []);
  const setDirection = useCallback((d: DirectionId) => {
    setState(d);
    document.documentElement.dataset.direction = d;
    try {
      window.localStorage.setItem(KEY, d);
    } catch {
      /* ignore */
    }
  }, []);
  return <Ctx.Provider value={{ direction, setDirection }}>{children}</Ctx.Provider>;
}

export const useDirection = () => useContext(Ctx);

/** Inline, pre-hydration: apply the stored direction before first paint. */
export const DIRECTION_BOOT_SCRIPT = `try{var u=new URL(location.href).searchParams.get('direction');var d=u||localStorage.getItem('${KEY}');if(d==='forge'||d==='synapse'||d==='aetherops'){document.documentElement.dataset.direction=d}}catch(e){}`;
