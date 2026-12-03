import { ArrowUpRight } from 'lucide-react';
import type { Data, Layout } from 'plotly.js-dist-min';
import { ModelMetrics, PredictedInventoryItem, RiskCategory } from '../types/inventory';
import { PlotlyChart } from './PlotlyChart';

interface OverviewViewProps {
  predictions: PredictedInventoryItem[];
  metrics: ModelMetrics;
  onInspectSku: (sku: string) => void;
  onNavigateRestock: () => void;
}

const RISK_COLORS: Record<RiskCategory, string> = {
  High: '#DC2626',
  Medium: '#D97706',
  Low: '#16A34A',
};

export function OverviewView({
  predictions,
  metrics,
  onInspectSku,
  onNavigateRestock,
}: OverviewViewProps) {
  const totalSkus = predictions.length;
  const highRiskItems = predictions.filter((p) => p.riskCategory === 'High');
  const mediumRiskItems = predictions.filter((p) => p.riskCategory === 'Medium');
  const lowRiskItems = predictions.filter((p) => p.riskCategory === 'Low');
  const totalRestockCost = predictions.reduce((sum, p) => sum + p.estimatedOrderCost, 0);

  // Chart 1: Top 15 at-risk SKUs inventory vs reorder point
  const topAtRisk = [...predictions]
    .sort((a, b) => b.stockoutProbability - a.stockoutProbability)
    .slice(0, 15);

  const inventoryChartData: Data[] = [
    {
      type: 'bar',
      name: 'Current Stock',
      x: topAtRisk.map((p) => p.sku),
      y: topAtRisk.map((p) => p.currentStock),
      marker: {
        color: topAtRisk.map((p) => RISK_COLORS[p.riskCategory]),
      },
      hovertemplate:
        '<b>%{x}</b><br>Current Stock: %{y} units<br>Probability: %{customdata}%<extra></extra>',
      customdata: topAtRisk.map((p) => p.stockoutProbability),
    },
    {
      type: 'scatter',
      mode: 'lines+markers',
      name: 'Reorder Point',
      x: topAtRisk.map((p) => p.sku),
      y: topAtRisk.map((p) => p.reorderPoint),
      line: { color: '#0F172A', width: 2, dash: 'dash' },
      marker: { size: 6, symbol: 'diamond', color: '#0F172A' },
      hovertemplate: '<b>%{x}</b><br>Reorder Point: %{y} units<extra></extra>',
    },
  ];

  const inventoryChartLayout: Partial<Layout> = {
    margin: { l: 48, r: 16, t: 32, b: 56 },
    legend: { orientation: 'h', y: 1.12, x: 0 },
    xaxis: { tickangle: -30, gridcolor: '#F1F5F9' },
    yaxis: { title: { text: 'Units' }, gridcolor: '#F1F5F9' },
  };

  // Chart 2: Risk Distribution Donut
  const riskCounts = [highRiskItems.length, mediumRiskItems.length, lowRiskItems.length];
  const donutData: Data[] = [
    {
      type: 'pie',
      labels: ['High Risk', 'Medium Risk', 'Low Risk'],
      values: riskCounts,
      hole: 0.58,
      marker: {
        colors: ['#DC2626', '#D97706', '#16A34A'],
      },
      textinfo: 'value+percent',
      textposition: 'inside',
      hovertemplate: '<b>%{label}</b><br>SKUs: %{value} (%{percent})<extra></extra>',
    },
  ];

  const donutLayout: Partial<Layout> = {
    margin: { l: 16, r: 16, t: 24, b: 36 },
    legend: { orientation: 'h', y: -0.08, x: 0.5, xanchor: 'center' },
  };

  // Chart 3: 8-Week Sales Velocity by Category
  const categoryMap = new Map<string, number[]>();
  predictions.forEach((p) => {
    const existing = categoryMap.get(p.category) ?? new Array(8).fill(0);
    p.weeklySales.forEach((val, idx) => {
      existing[idx] += val;
    });
    categoryMap.set(p.category, existing);
  });

  const categoryPalette = ['#1D4ED8', '#0F766E', '#B45309', '#4338CA', '#BE123C', '#334155'];
  const weeks = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8'];
  const salesTrendData: Data[] = Array.from(categoryMap.entries()).map(([cat, vals], idx) => ({
    type: 'scatter',
    mode: 'lines+markers',
    name: cat,
    x: weeks,
    y: vals,
    line: { width: 2.5, color: categoryPalette[idx % categoryPalette.length] },
    marker: { size: 6 },
    hovertemplate: `<b>${cat}</b><br>%{x}: %{y:,} units sold<extra></extra>`,
  }));

  const salesTrendLayout: Partial<Layout> = {
    margin: { l: 54, r: 16, t: 32, b: 38 },
    legend: { orientation: 'h', y: 1.15, x: 0 },
    xaxis: { gridcolor: '#F1F5F9' },
    yaxis: { title: { text: 'Weekly Units Sold' }, gridcolor: '#F1F5F9' },
  };

  // Chart 4: Days of Supply vs Lead Time Scatter
  const maxLt = Math.max(20, ...predictions.map((p) => p.leadTimeDays)) + 2;
  const scatterGroups: RiskCategory[] = ['High', 'Medium', 'Low'];
  const scatterData: Data[] = [
    ...scatterGroups.map((risk) => {
      const subset = predictions.filter((p) => p.riskCategory === risk);
      return {
        type: 'scatter' as const,
        mode: 'markers' as const,
        name: `${risk} Risk`,
        x: subset.map((p) => p.leadTimeDays),
        y: subset.map((p) => p.daysOfSupply),
        text: subset.map((p) => `${p.sku} · ${p.productName} (${p.stockoutProbability}%)`),
        marker: {
          color: RISK_COLORS[risk],
          size: subset.map((p) => Math.max(8, Math.min(22, p.dailySalesAvg * 1.1))),
          opacity: 0.82,
          line: { width: 1, color: '#FFFFFF' },
        },
        hovertemplate:
          '<b>%{text}</b><br>Lead Time: %{x} days<br>Days of Supply: %{y} days<extra></extra>',
      };
    }),
    {
      type: 'scatter',
      mode: 'lines',
      name: 'Stockout Boundary',
      x: [0, maxLt],
      y: [0, maxLt],
      line: { color: '#475569', dash: 'dot', width: 1.5 },
      hoverinfo: 'skip',
    },
  ];

  const scatterLayout: Partial<Layout> = {
    margin: { l: 52, r: 16, t: 32, b: 44 },
    legend: { orientation: 'h', y: 1.15, x: 0 },
    xaxis: { title: { text: 'Supplier Lead Time (Days)' }, gridcolor: '#F1F5F9' },
    yaxis: { title: { text: 'Days of Supply Remaining' }, gridcolor: '#F1F5F9' },
  };

  const immediateRestock = [...highRiskItems]
    .sort((a, b) => b.stockoutProbability - a.stockoutProbability)
    .slice(0, 6);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Catalog SKUs</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">{totalSkus}</div>
          <div className="mt-1 text-xs text-slate-500">Active monitored items</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">High Risk SKUs</div>
          <div className="mt-1.5 text-2xl font-semibold text-red-600 tabular-nums">
            {highRiskItems.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {totalSkus > 0 ? Math.round((highRiskItems.length / totalSkus) * 100) : 0}% of catalog
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Medium Risk SKUs</div>
          <div className="mt-1.5 text-2xl font-semibold text-amber-600 tabular-nums">
            {mediumRiskItems.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Watchlist items</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Model Accuracy</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">
            {(metrics.accuracy * 100).toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            ROC AUC {metrics.rocAuc.toFixed(3)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 col-span-2 lg:col-span-1">
          <div className="text-xs font-medium text-slate-500">Est. Restock Budget</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">
            ${totalRestockCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </div>
          <div className="mt-1 text-xs text-slate-500">Recommended PO total</div>
        </div>
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-baseline justify-between gap-4 mb-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Inventory Levels vs. Reorder Point
              </h2>
              <p className="text-xs text-slate-500">
                Top 15 SKUs ranked by Random Forest stockout probability
              </p>
            </div>
          </div>
          <PlotlyChart data={inventoryChartData} layout={inventoryChartLayout} height={330} />
        </section>

        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-2">
            <h2 className="text-sm font-semibold text-slate-900">Stockout Risk Breakdown</h2>
            <p className="text-xs text-slate-500">Catalog distribution across risk tiers</p>
          </div>
          <PlotlyChart data={donutData} layout={donutLayout} height={330} />
        </section>
      </div>

      {/* Secondary Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-2">
            <h2 className="text-sm font-semibold text-slate-900">8-Week Sales Velocity by Category</h2>
            <p className="text-xs text-slate-500">Weekly unit demand trajectory across product lines</p>
          </div>
          <PlotlyChart data={salesTrendData} layout={salesTrendLayout} height={310} />
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Days of Supply vs. Supplier Lead Time
            </h2>
            <p className="text-xs text-slate-500">
              Items below the dotted diagonal line face imminent lead-time depletion
            </p>
          </div>
          <PlotlyChart data={scatterData} layout={scatterLayout} height={310} />
        </section>
      </div>

      {/* Immediate Restock Priority Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Immediate Restock Priorities</h2>
            <p className="text-xs text-slate-500">
              Highest-risk SKUs requiring purchase orders before supplier lead time expires
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateRestock}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Restock Planner
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">SKU</th>
                <th className="py-2.5 px-4">Product</th>
                <th className="py-2.5 px-4 text-right">Stock</th>
                <th className="py-2.5 px-4 text-right">Days Supply</th>
                <th className="py-2.5 px-4 text-right">Lead Time</th>
                <th className="py-2.5 px-4 text-right">Risk Prob.</th>
                <th className="py-2.5 px-4 text-right">Rec. Order</th>
                <th className="py-2.5 px-4 text-right">Order By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {immediateRestock.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                    No High-Risk SKUs detected under current risk thresholds.
                  </td>
                </tr>
              ) : (
                immediateRestock.map((item) => (
                  <tr
                    key={item.sku}
                    onClick={() => onInspectSku(item.sku)}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap">
                      {item.sku}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900">
                      <div className="font-medium truncate max-w-[220px]">{item.productName}</div>
                      <div className="text-xs text-slate-500">{item.category}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {item.currentStock}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-600 font-medium">
                      {item.daysOfSupply.toFixed(1)}d
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {item.leadTimeDays}d
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-red-600">
                      {item.stockoutProbability.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 font-medium">
                      {item.recommendedOrderQty} units
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {item.orderByDate}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
