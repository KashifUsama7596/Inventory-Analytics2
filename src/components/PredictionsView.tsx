import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { Data, Layout } from 'plotly.js-dist-min';
import { PredictedInventoryItem, RiskCategory } from '../types/inventory';
import { PlotlyChart } from './PlotlyChart';

interface PredictionsViewProps {
  predictions: PredictedInventoryItem[];
  selectedSku: string | null;
  onSelectSku: (sku: string) => void;
}

type RiskFilter = 'All' | RiskCategory;

export function PredictionsView({
  predictions,
  selectedSku,
  onSelectSku,
}: PredictionsViewProps) {
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'prob' | 'dos' | 'stock'>('prob');

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(predictions.map((p) => p.category))).sort()],
    [predictions]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return predictions
      .filter((item) => {
        if (riskFilter !== 'All' && item.riskCategory !== riskFilter) return false;
        if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
        if (
          q &&
          !item.sku.toLowerCase().includes(q) &&
          !item.productName.toLowerCase().includes(q) &&
          !item.supplier.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'dos') return a.daysOfSupply - b.daysOfSupply;
        if (sortBy === 'stock') return a.currentStock - b.currentStock;
        return b.stockoutProbability - a.stockoutProbability;
      });
  }, [predictions, search, riskFilter, categoryFilter, sortBy]);

  const inspectedItem = useMemo(() => {
    if (selectedSku) {
      const found = predictions.find((p) => p.sku === selectedSku);
      if (found) return found;
    }
    return filtered[0] ?? predictions[0] ?? null;
  }, [predictions, filtered, selectedSku]);

  const skuTrendData: Data[] = useMemo(() => {
    if (!inspectedItem) return [];
    const weeks = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8'];
    return [
      {
        type: 'scatter',
        mode: 'lines+markers',
        name: 'Weekly Units Sold',
        x: weeks,
        y: inspectedItem.weeklySales,
        line: { color: '#1D4ED8', width: 2.5 },
        marker: { size: 7, color: '#1D4ED8' },
        fill: 'tozeroy',
        fillcolor: 'rgba(29, 78, 216, 0.08)',
        hovertemplate: '%{x}: %{y} units<extra></extra>',
      },
      {
        type: 'scatter',
        mode: 'lines',
        name: 'Weekly Baseline Avg',
        x: weeks,
        y: weeks.map(() => Number((inspectedItem.dailySalesAvg * 7).toFixed(1))),
        line: { color: '#64748B', width: 1.5, dash: 'dash' },
        hovertemplate: 'Baseline: %{y} units/wk<extra></extra>',
      },
    ];
  }, [inspectedItem]);

  const skuTrendLayout: Partial<Layout> = {
    margin: { l: 46, r: 16, t: 24, b: 32 },
    legend: { orientation: 'h', y: 1.15, x: 0 },
    xaxis: { gridcolor: '#F1F5F9' },
    yaxis: { title: { text: 'Units' }, gridcolor: '#F1F5F9' },
  };

  const renderRiskText = (risk: RiskCategory) => {
    if (risk === 'High') return <span className="font-semibold text-red-600">High Risk</span>;
    if (risk === 'Medium') return <span className="font-semibold text-amber-600">Medium Risk</span>;
    return <span className="font-semibold text-emerald-600">Low Risk</span>;
  };

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SKU, product, or supplier..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
            {(['All', 'High', 'Medium', 'Low'] as RiskFilter[]).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setRiskFilter(tier)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  riskFilter === tier
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tier === 'All' ? 'All Tiers' : `${tier} Risk`}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'All' ? 'All Categories' : cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort predictions"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'prob' | 'dos' | 'stock')}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="prob">Sort: Highest Risk</option>
            <option value="dos">Sort: Lowest Days of Supply</option>
            <option value="stock">Sort: Lowest Stock</option>
          </select>
        </div>
      </div>

      {/* Main Split: Predictions Table + SKU Demand Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Product Stockout Predictions ({filtered.length})
            </h2>
            <span className="text-xs text-slate-500">Click any row to inspect sales velocity</span>
          </div>
          <div className="overflow-x-auto max-h-[580px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
                <tr className="text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">SKU</th>
                  <th className="py-2.5 px-4">Product</th>
                  <th className="py-2.5 px-4 text-right">Stock</th>
                  <th className="py-2.5 px-4 text-right">ROP</th>
                  <th className="py-2.5 px-4 text-right">Daily Sales</th>
                  <th className="py-2.5 px-4 text-right">Supply</th>
                  <th className="py-2.5 px-4 text-right">Risk %</th>
                  <th className="py-2.5 px-4">Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-xs text-slate-500">
                      No products match the active filters.
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => {
                    const isSelected = inspectedItem?.sku === item.sku;
                    return (
                      <tr
                        key={item.sku}
                        onClick={() => onSelectSku(item.sku)}
                        className={`transition-colors cursor-pointer ${
                          isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                          {item.sku}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900 truncate max-w-[200px]">
                            {item.productName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {item.category} · {item.supplier}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                          {item.currentStock}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                          {item.reorderPoint}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {item.dailySalesAvg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {item.daysOfSupply.toFixed(1)}d
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {item.stockoutProbability.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                          {renderRiskText(item.riskCategory)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* SKU Demand Inspector */}
        <aside className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          {inspectedItem ? (
            <>
              <div className="border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-mono font-medium text-slate-700">{inspectedItem.sku}</span>
                  <span>{renderRiskText(inspectedItem.riskCategory)}</span>
                </div>
                <h3 className="mt-1 text-base font-semibold text-slate-900">
                  {inspectedItem.productName}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {inspectedItem.category} · {inspectedItem.supplier}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-slate-50 rounded-md">
                  <div className="text-slate-500">Predicted Risk</div>
                  <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {inspectedItem.stockoutProbability.toFixed(1)}%
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-md">
                  <div className="text-slate-500">8-Week Trend</div>
                  <div
                    className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
                      inspectedItem.salesTrendPct >= 0 ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {inspectedItem.salesTrendPct >= 0 ? '+' : ''}
                    {inspectedItem.salesTrendPct.toFixed(1)}%
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-md">
                  <div className="text-slate-500">Lead-Time Demand</div>
                  <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900">
                    {inspectedItem.leadTimeDemand.toFixed(0)} units
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-md">
                  <div className="text-slate-500">Rec. Order Qty</div>
                  <div className="mt-1 text-base font-semibold font-mono tabular-nums text-blue-700">
                    {inspectedItem.recommendedOrderQty} units
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-700 mb-1">
                  8-Week Sales History
                </h4>
                <PlotlyChart data={skuTrendData} layout={skuTrendLayout} height={220} />
              </div>

              <div className="border-t border-slate-100 pt-3 text-xs text-slate-600 space-y-1.5">
                <div className="flex justify-between">
                  <span>Open Purchase Orders</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {inspectedItem.openPoQty} units
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Safety Stock Buffer</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {inspectedItem.safetyStock} units
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Suggested Order-By Date</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {inspectedItem.orderByDate}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Estimated PO Cost</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    ${inspectedItem.estimatedOrderCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">
              Select a SKU to inspect demand history and restocking calculations.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
