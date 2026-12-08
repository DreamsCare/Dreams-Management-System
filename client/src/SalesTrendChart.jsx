import React from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export default function SalesTrendChart({ data, xDataKey = 'name', yDataKey = 'sales', seriesName, valueFormatter }) {
  return <ResponsiveContainer width="100%" height={260}>
    <AreaChart data={data}>
      <defs>
        <linearGradient id="sales" x1="0" y1="0" x2="0" y2="1">
          <stop offset="5%" stopColor="#b28a3e" stopOpacity={0.35}/>
          <stop offset="95%" stopColor="#b28a3e" stopOpacity={0}/>
        </linearGradient>
      </defs>
      <CartesianGrid strokeDasharray="3 3" vertical={false}/>
      <XAxis dataKey={xDataKey}/>
      <YAxis/>
      <Tooltip formatter={valueFormatter}/>
      <Area type="monotone" dataKey={yDataKey} name={seriesName} stroke="#642441" strokeWidth={3} fill="url(#sales)"/>
    </AreaChart>
  </ResponsiveContainer>;
}
