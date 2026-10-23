import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const TONES = ["#ed2ab6", "#20c6d5", "#8b5cf6", "#f59e0b", "#22c55e"];
const GRID = "rgba(145,155,168,.16)";
const AXIS = { fill: "#9299a4", fontSize: 11 };
const TOOLTIP_STYLE = {
  background: "#111318", border: "1px solid rgba(164,172,185,.18)",
  borderRadius: 10, color: "#f8fafc", fontSize: 12,
  boxShadow: "0 6px 20px rgba(0,0,0,.18)",
};
const TOOLTIP_TEXT = { color: "#f8fafc" };
const TOOLTIP_LABEL = { color: "#cbd5e1" };

function NoData({ children }) {
  return <div className="flex min-h-48 items-center justify-center rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">{children}</div>;
}

export function DeadlineTrendChart({ items = [], hasData = false }) {
  if (!hasData) return <NoData>Nenhum entregável com prazo registrado nessas seis semanas.</NoData>;
  return (
    <div className="os-management-chart" role="img" aria-label="Gráfico de entregáveis previstos e atualmente publicados, agrupados por semana de prazo">
      <div className="h-56 w-full sm:h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={items} margin={{ top: 12, right: 13, left: -24, bottom: 0 }}>
            <CartesianGrid stroke={GRID} strokeDasharray="3 4" vertical={false} />
            <XAxis dataKey="semana" tick={AXIS} tickLine={false} axisLine={false} />
            <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
            <Tooltip cursor={false} contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_TEXT} labelStyle={TOOLTIP_LABEL} />
            <Line type="monotone" dataKey="previstos" name="Com prazo na semana" stroke={TONES[1]} strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
            <Line type="monotone" dataKey="publicados" name="Atualmente publicados" stroke={TONES[0]} strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-4 px-2 text-[11px] text-muted-foreground">
        <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-next-cyan" />Com prazo na semana</span>
        <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-next-pink" />Atualmente publicados</span>
      </div>
      <p className="mt-2 text-[11px] leading-5 text-muted-foreground">O gráfico agrupa entregáveis pela data de prazo. “Publicados” é o status atual, não a data histórica da publicação.</p>
    </div>
  );
}

export function CycleHealthChart({ items = [] }) {
  if (!items.length) return <NoData>Não há ciclos ativos disponíveis para análise.</NoData>;
  const total = items.reduce((acc, item) => acc + item.quantidade, 0);
  return (
    <div>
      <div className="os-management-chart relative h-52 w-full" role="img" aria-label="Distribuição dos ciclos ativos por classificação de saúde">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={items} dataKey="quantidade" nameKey="label" innerRadius={58} outerRadius={81} stroke="none" paddingAngle={2}>
              {items.map((item) => (
                <Cell key={item.status} fill={item.status === "bloqueado" ? "#f59e0b" : item.status === "atrasado" ? "#ef4444" : item.status === "atencao" ? "#a78bfa" : item.status === "saudavel" ? "#20c6d5" : "#22c55e"} />
              ))}
            </Pie>
            <Tooltip cursor={false} contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_TEXT} labelStyle={TOOLTIP_LABEL} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-black text-foreground">{total}</span>
          <span className="text-[10px] text-muted-foreground">ciclos ativos</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 pt-2">
        {items.map((item) => (
          <div key={item.status} className="flex items-center justify-between gap-2 rounded-lg bg-secondary/40 px-2 py-1.5 text-[11px]">
            <span className="truncate text-muted-foreground">{item.label}</span><strong className="tabular-nums text-foreground">{item.quantidade}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PipelineChart({ items = [] }) {
  if (!items.some((item) => item.quantidade)) return <NoData>Nenhum entregável registrado no conjunto carregado.</NoData>;
  return (
    <div className="os-management-chart h-60 w-full" role="img" aria-label="Quantidade de entregáveis por etapa do fluxo">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={items} layout="vertical" margin={{ top: 0, right: 22, left: 22, bottom: 0 }}>
          <CartesianGrid stroke={GRID} horizontal={false} strokeDasharray="3 4" />
          <XAxis type="number" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="status" width={108} tick={AXIS} tickLine={false} axisLine={false} />
          <Tooltip cursor={false} contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_TEXT} labelStyle={TOOLTIP_LABEL} />
          <Bar dataKey="quantidade" name="Entregáveis" barSize={21} radius={[0, 6, 6, 0]}>
            {items.map((item, index) => <Cell key={item.status} fill={TONES[index % TONES.length]} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TeamWorkloadChart({ items = [] }) {
  if (!items.some((item) => item.openTasks)) return <NoData>Não há tarefas abertas com carga identificada.</NoData>;
  return (
    <div>
      <div className="os-management-chart h-64 w-full" role="img" aria-label="Tarefas abertas e atrasadas por responsável">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={items} layout="vertical" margin={{ top: 0, right: 14, left: 4, bottom: 0 }}>
            <CartesianGrid stroke={GRID} horizontal={false} strokeDasharray="3 4" />
            <XAxis type="number" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
            <YAxis type="category" dataKey="name" width={92} tick={AXIS} tickLine={false} axisLine={false} />
            <Tooltip cursor={false} contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_TEXT} labelStyle={TOOLTIP_LABEL} labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ""} />
            <Bar dataKey="openTasks" name="Abertas" fill={TONES[1]} barSize={12} radius={[0, 4, 4, 0]} />
            <Bar dataKey="overdue" name="Atrasadas (incluídas nas abertas)" fill="#f97373" barSize={12} radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-[11px] leading-5 text-muted-foreground">Atrasadas fazem parte das tarefas abertas. Contagem por responsável registrado, não por horas de trabalho.</p>
    </div>
  );
}
