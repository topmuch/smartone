"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DayStat } from "../stats-lib";

export function StatsChart({ days }: { days: DayStat[] }) {
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={days} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#d6d3d1" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} tick={{ fill: "#78716c" }} />
          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            fontSize={12}
            tick={{ fill: "#78716c" }}
          />
          <Tooltip
            cursor={{ fill: "rgba(6, 78, 59, 0.06)" }}
            contentStyle={{ borderRadius: 12, border: "1px solid #d6d3d1", fontSize: 13 }}
          />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 13 }} />
          <Bar dataKey="entries" name="Entrées" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={36} />
          <Bar dataKey="exits" name="Sorties" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
