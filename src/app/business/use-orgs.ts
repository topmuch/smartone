"use client";

import { useCallback, useEffect, useState } from "react";

export type OrgLight = {
  id: string;
  name: string;
  type: string;
  logo: string | null;
  role: string;
  roleLabel: string;
};

/**
 * Charge « mes organisations » (GET /api/core/organisations) et sélectionne
 * celle du produit Smart Business pour les rôles demandés.
 * Sélection mémorisée par rôle dans localStorage.
 */
export function useBusinessOrg(roles: string[]): {
  orgs: OrgLight[];
  orgId: string | null;
  setOrgId: (id: string) => void;
  loading: boolean;
  denied: boolean;
  reload: () => void;
} {
  const [orgs, setOrgs] = useState<OrgLight[]>([]);
  const [orgId, setOrgIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [nonce, setNonce] = useState(0);
  const storageKey = `smartone-business-org-${roles.join("-")}`;

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    async function load() {
      setLoading(true);
      try {
        const res = await fetch("/api/core/organisations");
        const data = (await res.json().catch(() => null)) as
          | { organisations?: { organisation: { id: string; name: string; type: string; logo: string | null }; role: string; roleLabel: string }[] }
          | null;
        if (!res.ok || !data?.organisations) {
          if (alive) setDenied(true);
          return;
        }
        const business = data.organisations
          .filter((o) => o.organisation.type === "BUSINESS" && roles.includes(o.role))
          .map((o) => ({
            id: o.organisation.id,
            name: o.organisation.name,
            type: o.organisation.type,
            logo: o.organisation.logo,
            role: o.role,
            roleLabel: o.roleLabel,
          }));
        if (!alive) return;
        setOrgs(business);
        setDenied(business.length === 0);
        const saved = window.localStorage.getItem(storageKey);
        const current = business.find((o) => o.id === saved) ?? business[0];
        setOrgIdState(current?.id ?? null);
      } catch {
        if (alive) setDenied(true);
      } finally {
        if (alive) setLoading(false);
      }
    }
    void load();
    return () => {
      alive = false;
    };
  }, [nonce, roles.join(",")]);

  const setOrgId = useCallback(
    (id: string) => {
      setOrgIdState(id);
      window.localStorage.setItem(storageKey, id);
    },
    [storageKey]
  );

  return { orgs, orgId, setOrgId, loading, denied, reload };
}
