// Filtres partagés du journal de scans superadmin (route principale + export).
export function parseFilters(url: URL) {
  const orgId = url.searchParams.get("orgId") || undefined;
  const direction = url.searchParams.get("direction") || undefined;
  const result = url.searchParams.get("result") || undefined;
  const q = url.searchParams.get("q")?.trim() || undefined;
  const from = url.searchParams.get("from") ? new Date(`${url.searchParams.get("from")}T00:00:00.000Z`) : undefined;
  const to = url.searchParams.get("to") ? new Date(`${url.searchParams.get("to")}T23:59:59.999Z`) : undefined;
  return { orgId, direction, result, q, from, to };
}

export function whereOf(f: ReturnType<typeof parseFilters>) {
  return {
    ...(f.orgId ? { organisationId: f.orgId } : {}),
    ...(f.direction ? { direction: f.direction } : {}),
    ...(f.result ? { result: f.result } : {}),
    ...(f.q ? { OR: [{ personName: { contains: f.q } }, { sujetId: f.q }, { scannerName: { contains: f.q } }] } : {}),
    ...(f.from || f.to
      ? {
          serverTime: {
            ...(f.from ? { gte: f.from } : {}),
            ...(f.to ? { lte: f.to } : {}),
          },
        }
      : {}),
  };
}
