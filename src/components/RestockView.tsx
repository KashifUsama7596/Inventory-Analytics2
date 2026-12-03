import { Download } from 'lucide-react';
import type { Data, Layout } from 'plotly.js-dist-min';
import { ModelConfig, PredictedInventoryItem } from '../types/inventory';
import { serializeRestockCsv } from '../utils/csvParser';
import { PlotlyChart } from './PlotlyChart';

interface RestockViewProps {
  predictions: PredictedInventoryItem[];
  config: ModelConfig;
  onUpdateConfig: (patch: Partial<ModelConfig>) => void;
}

export function RestockView({ predictions, config, onUpdateConfig }: RestockViewProps) {
  const restockItems = predictions
    .filter((p) => p.recommendedOrderQty > 0)
    .sort((a, b) => b.stockoutProbability - a.stockoutProbability || b.estimatedOrderCost - a.estimatedOrderCost);

  const totalUnits = restockItems.reduce((acc, i) => acc + i.recommendedOrderQty, 0);
  const totalCost = restockItems.reduce((acc, i) => acc + i.estimatedOrderCost, 0);
  const immediateCount = restockItems.filter((i) => i.recommendedAction === 'Order Immediately').length;

  // Supplier Spend Breakdown Plotly Chart
  const supplierSpend = new Map<string, number>();
  restockItems.forEach((item) => {
    supplierSpend.set(item.supplier, (supplierSpend.get(item.supplier) ?? 0) + item.estimatedOrderCost);
  });
  const sortedSuppliers = Array.from(supplierSpend.entries()).sort((a, b) => b[1] - a[1]);

  const supplierChartData: Data[] = [
    {
      type: 'bar',
      x: sortedSuppliers.map(([s]) => s),
      y: sortedSuppliers.map(([, cost]) => Number(cost.toFixed(2))),
      marker: { color: '#1D4ED8' },
      hovertemplate: '<b>%{x}</b><br>Est. PO Spend: $%{y:,.2f}<extra></extra>',
    },
  ];

  const supplierChartLayout: Partial<Layout> = {
    margin: { l: 56, r: 16, t: 20, b: 48 },
    xaxis: { gridcolor: '#F1F5F9' },
    yaxis: { title: { text: 'Order Cost ($)' }, gridcolor: '#F1F5F9' },
  };

  const handleDownloadCsv = () => {
    const rows = restockItems.map((item) => ({
      sku: item.sku,
      product_name: item.productName,
      supplier: item.supplier,
      risk_category: item.riskCategory,
      stockout_probability_pct: item.stockoutProbability,
      current_stock: item.currentStock,
      open_po_qty: item.openPoQty,
      recommended_order_qty: item.recommendedOrderQty,
      unit_cost: item.unitCost,
      estimated_order_cost: item.estimatedOrderCost,
      order_by_date: item.orderByDate,
      recommended_action: item.recommendedAction,
    }));
    const csv = serializeRestockCsv(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `restock_recommendations_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Policy Controls */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Replenishment Policy Parameters</h2>
            <p className="text-xs text-slate-500">
              Adjust target days of coverage and risk thresholds to recalculate recommended order quantities
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={restockItems.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download Restock CSV
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-700">Target Stock Coverage</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {config.targetCoverageDays} days
              </span>
            </div>
            <input
              type="range"
              min={7}
              max={45}
              step={7}
              value={config.targetCoverageDays}
              onChange={(e) => onUpdateConfig({ targetCoverageDays: Number(e.target.value) })}
              className="w-full accent-blue-700 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-700">High Risk Threshold</span>
              <span className="font-mono tabular-nums font-semibold text-red-600">
                ≥ {config.highThresholdPct}%
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={85}
              step={5}
              value={config.highThresholdPct}
              onChange={(e) => onUpdateConfig({ highThresholdPct: Number(e.target.value) })}
              className="w-full accent-blue-700 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-700">Medium Risk Threshold</span>
              <span className="font-mono tabular-nums font-semibold text-amber-600">
                ≥ {config.mediumThresholdPct}%
              </span>
            </div>
            <input
              type="range"
              min={20}
              max={45}
              step={5}
              value={config.mediumThresholdPct}
              onChange={(e) => onUpdateConfig({ mediumThresholdPct: Number(e.target.value) })}
              className="w-full accent-blue-700 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">SKUs Requiring Reorder</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">
            {restockItems.length}
          </div>
          <div className="mt-1 text-xs text-red-600 font-medium tabular-nums">
            {immediateCount} require immediate PO
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Total Units to Order</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">
            {totalUnits.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500">Net of current stock & open POs</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Total Estimated PO Value</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">
            ${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="mt-1 text-xs text-slate-500">At current supplier unit cost</div>
        </div>
      </div>

      {/* Supplier Spend Chart */}
      {restockItems.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-1">
            Estimated Purchase Order Spend by Supplier
          </h2>
          <p className="text-xs text-slate-500 mb-2">
            Consolidated replenishment allocation across active vendors
          </p>
          <PlotlyChart data={supplierChartData} layout={supplierChartLayout} height={260} />
        </section>
      )}

      {/* Restock Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Actionable Restocking Schedule ({restockItems.length} items)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">SKU</th>
                <th className="py-2.5 px-4">Product & Supplier</th>
                <th className="py-2.5 px-4">Action</th>
                <th className="py-2.5 px-4 text-right">Risk %</th>
                <th className="py-2.5 px-4 text-right">On Hand</th>
                <th className="py-2.5 px-4 text-right">Open PO</th>
                <th className="py-2.5 px-4 text-right">Order Qty</th>
                <th className="py-2.5 px-4 text-right">Est. Cost</th>
                <th className="py-2.5 px-4 text-right">Order By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {restockItems.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-xs text-slate-500">
                    All inventory levels meet target coverage days. No reorders needed.
                  </td>
                </tr>
              ) : (
                restockItems.map((item) => (
                  <tr key={item.sku} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {item.sku}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{item.productName}</div>
                      <div className="text-xs text-slate-500">{item.supplier}</div>
                    </td>
                    <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          item.recommendedAction === 'Order Immediately'
                            ? 'text-red-600'
                            : item.recommendedAction === 'Schedule This Week'
                              ? 'text-amber-600'
                              : 'text-slate-700'
                        }`}
                      >
                        {item.recommendedAction}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                      {item.stockoutProbability.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {item.currentStock}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                      {item.openPoQty}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                      {item.recommendedOrderQty}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                      ${item.estimatedOrderCost.toLocaleString(undefined, { minimumFractionDigits: 2 })}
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
