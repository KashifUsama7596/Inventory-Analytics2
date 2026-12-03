import type { Data, Layout } from 'plotly.js-dist-min';
import { ModelConfig, ModelMetrics } from '../types/inventory';
import { PlotlyChart } from './PlotlyChart';

interface ModelPerformanceViewProps {
  metrics: ModelMetrics;
  config: ModelConfig;
  hasGroundTruthLabels: boolean;
  onUpdateConfig: (patch: Partial<ModelConfig>) => void;
}

export function ModelPerformanceView({
  metrics,
  config,
  hasGroundTruthLabels,
  onUpdateConfig,
}: ModelPerformanceViewProps) {
  const [[tn, fp], [fn, tp]] = metrics.confusionMatrix;

  // Confusion Matrix Heatmap
  const cmData: Data[] = [
    {
      type: 'heatmap',
      z: [
        [tn, fp],
        [fn, tp],
      ],
      x: ['Predicted Safe (0)', 'Predicted Stockout (1)'],
      y: ['Actual Safe (0)', 'Actual Stockout (1)'],
      colorscale: [
        [0, '#EFF6FF'],
        [1, '#1D4ED8'],
      ],
      showscale: false,
      text: [
        [`TN: ${tn}`, `FP: ${fp}`],
        [`FN: ${fn}`, `TP: ${tp}`],
      ] as unknown as string[],
      texttemplate: '%{text}',
      textfont: { size: 14, family: 'JetBrains Mono, monospace' },
      hovertemplate: '%{y} / %{x}<br>Count: %{z}<extra></extra>',
    },
  ];

  const cmLayout: Partial<Layout> = {
    margin: { l: 140, r: 24, t: 20, b: 48 },
    yaxis: { autorange: 'reversed' },
  };

  // Feature Importance Horizontal Bar Chart
  const fiData: Data[] = [
    {
      type: 'bar',
      orientation: 'h',
      x: metrics.featureImportances.map((f) => Number((f.importance * 100).toFixed(2))),
      y: metrics.featureImportances.map((f) => f.featureLabel),
      marker: { color: '#1D4ED8' },
      hovertemplate: '<b>%{y}</b><br>Importance: %{x:.2f}%<extra></extra>',
    },
  ];

  const fiLayout: Partial<Layout> = {
    margin: { l: 148, r: 24, t: 20, b: 42 },
    xaxis: { title: { text: 'Relative Gini Importance (%)' }, gridcolor: '#F1F5F9' },
    yaxis: { automargin: true },
  };

  return (
    <div className="space-y-6">
      {/* Hyperparameter Tuner */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-4 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Random Forest Classifier Configuration
            </h2>
            <p className="text-xs text-slate-500">
              {hasGroundTruthLabels
                ? 'Trained on uploaded historical stockout labels'
                : 'Trained on inventory coverage & lead-time risk signals'}{' '}
              · {metrics.trainSamples} train samples · {metrics.testSamples} validation samples
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            OOB Accuracy Est.: {(metrics.oobAccuracyEstimate * 100).toFixed(1)}%
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-700">Number of Trees (n_estimators)</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {config.nEstimators}
              </span>
            </div>
            <input
              type="range"
              min={25}
              max={200}
              step={25}
              value={config.nEstimators}
              onChange={(e) => onUpdateConfig({ nEstimators: Number(e.target.value) })}
              className="w-full accent-blue-700 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-700">Max Tree Depth</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {config.maxDepth}
              </span>
            </div>
            <input
              type="range"
              min={3}
              max={14}
              step={1}
              value={config.maxDepth}
              onChange={(e) => onUpdateConfig({ maxDepth: Number(e.target.value) })}
              className="w-full accent-blue-700 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-700">Validation Split</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {config.testSplitPct}%
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={40}
              step={5}
              value={config.testSplitPct}
              onChange={(e) => onUpdateConfig({ testSplitPct: Number(e.target.value) })}
              className="w-full accent-blue-700 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Evaluation Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Accuracy</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {(metrics.accuracy * 100).toFixed(1)}%
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Precision (Stockout)</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {(metrics.precision * 100).toFixed(1)}%
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Recall (Sensitivity)</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {(metrics.recall * 100).toFixed(1)}%
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">F1 Score</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {(metrics.f1 * 100).toFixed(1)}%
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 col-span-2 lg:col-span-1">
          <div className="text-xs font-medium text-slate-500">ROC AUC</div>
          <div className="mt-1.5 text-2xl font-semibold text-blue-700 font-mono tabular-nums">
            {metrics.rocAuc.toFixed(3)}
          </div>
        </div>
      </div>

      {/* Confusion Matrix & Feature Importance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900">Confusion Matrix</h2>
          <p className="text-xs text-slate-500 mb-2">
            Validation set predictions vs. actual stockout outcomes
          </p>
          <PlotlyChart data={cmData} layout={cmLayout} height={320} />
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900">Feature Importance</h2>
          <p className="text-xs text-slate-500 mb-2">
            Normalized Gini impurity reduction across all {config.nEstimators} decision trees
          </p>
          <PlotlyChart data={fiData} layout={fiLayout} height={320} />
        </section>
      </div>

      {/* Classification Report Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Classification Report</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Class</th>
                <th className="py-2.5 px-4 text-right">Precision</th>
                <th className="py-2.5 px-4 text-right">Recall</th>
                <th className="py-2.5 px-4 text-right">F1-Score</th>
                <th className="py-2.5 px-4 text-right">Support</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {metrics.classReport.map((row) => (
                <tr key={row.label} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-medium text-slate-900">{row.label}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {(row.precision * 100).toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {(row.recall * 100).toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {(row.f1 * 100).toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {row.support}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
