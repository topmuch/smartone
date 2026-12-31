"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type MoisStat = { label: string; organisations: number; utilisateurs: number; scans: number };

/** Croissance mensuelle (12 derniers mois) : organisations, utilisateurs, scans. */
export function CroissanceChart({ data }: { data: MoisStat[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#d6d3d1" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} tick={{ fill: "#78716c" }} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} tick={{ fill: "#78716c" }} />
          <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #d6d3d1", fontSize: 13 }} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          <Line type="monotone" dataKey="organisations" name="Organisations" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="utilisateurs" name="Utilisateurs" stroke="var(--chart-2)" strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="scans" name="Scans" stroke="#b45309" strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export type TypeStat = { label: string; cité: number; écoles: number; boutiques: number };

/** Organisations par type (répartition du parc). */
export function TypesChart({ data }: { data: TypeStat[] }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#d6d3d1" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} tick={{ fill: "#78716c" }} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} tick={{ fill: "#78716c" }} />
          <Tooltip cursor={{ fill: "rgba(6, 78, 59, 0.06)" }} contentStyle={{ borderRadius: 12, border: "1px solid #d6d3d1", fontSize: 13 }} />
          <Bar dataKey="cité" name="Smart Cité" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={40} />
          <Bar dataKey="écoles" name="Smart School" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={40} />
          <Bar dataKey="boutiques" name="Smart Business" fill="#b45309" radius={[4, 4, 0, 0]} maxBarSize={40} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
