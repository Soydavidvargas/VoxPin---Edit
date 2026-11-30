import { useEffect, useMemo, useState } from 'react';
import { getBarriosPorMunicipio, normalizeNeighborhood } from '../data/colombiaTerritoryData';
import { loadBarriosCatalog } from '../services/geocodingService';

export function useBarriosCatalog(municipio: string, departamento: string) {
  const key = departamento + ':' + municipio;
  const [catalog, setCatalog] = useState<{ key: string; names: string[] }>();
  useEffect(() => {
    if (!municipio) return;
    let current = true;
    void loadBarriosCatalog(municipio, departamento).then((items) => {
      if (current) setCatalog({ key, names: items.map((item) => item.name) });
    });
    return () => { current = false; };
  }, [key, municipio, departamento]);

  const names = useMemo(() => {
    const local = getBarriosPorMunicipio(municipio, departamento);
    const online = catalog?.key === key ? catalog.names : [];
    const unique = new Map([...local, ...online].map((name) => [normalizeNeighborhood(name), name]));
    return [...unique.values()].sort((first, second) => first.localeCompare(second, 'es-CO'));
  }, [catalog, key, municipio, departamento]);
  return { names, loading: Boolean(municipio && catalog?.key !== key) };
}
