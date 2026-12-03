import { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Code2,
  Download,
  Layers,
  Menu,
  PackageCheck,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import sampleCsvRaw from '../sample_inventory.csv?raw';
import { ModelPerformanceView } from './components/ModelPerformanceView';
import { OverviewView } from './components/OverviewView';
import { PredictionsView } from './components/PredictionsView';
import { RestockView } from './components/RestockView';
import { StreamlitCodeView } from './components/StreamlitCodeView';
import { trainAndPredictRandomForest } from './ml/randomForest';
import { ModelConfig } from './types/inventory';
import { normalizeInventoryRows } from './utils/csvParser';

type NavTab = 'overview' | 'predictions' | 'restock' | 'model' | 'streamlit';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof BarChart3 }> = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'predictions', label: 'Risk Predictions', icon: Layers },
  { id: 'restock', label: 'Restock Planner', icon: PackageCheck },
  { id: 'model', label: 'Model Performance', icon: SlidersHorizontal },
  { id: 'streamlit', label: 'Streamlit Code', icon: Code2 },
];

const DEFAULT_CONFIG: ModelConfig = {
  nEstimators: 100,
  maxDepth: 8,
  testSplitPct: 25,
  highThresholdPct: 65,
  mediumThresholdPct: 35,
  targetCoverageDays: 21,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [csvText, setCsvText] = useState<string>(sampleCsvRaw);
  const [sourceName, setSourceName] = useState<string>('sample_inventory.csv');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [config, setConfig] = useState<ModelConfig>(DEFAULT_CONFIG);
  const [selectedSku, setSelectedSku] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsedDataset = useMemo(() => {
    return normalizeInventoryRows(csvText);
  }, [csvText]);

  const { predictions, metrics } = useMemo(() => {
    return trainAndPredictRandomForest(parsedDataset.records, config);
  }, [parsedDataset.records, config]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result ?? '');
        // Validate before committing state
        normalizeInventoryRows(text);
        setCsvText(text);
        setSourceName(file.name);
        setSelectedSku(null);
        setUploadError(null);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'Unable to parse uploaded CSV file.');
      }
    };
    reader.onerror = () => {
      setUploadError('Failed to read the selected file.');
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleResetSample = () => {
    setCsvText(sampleCsvRaw);
    setSourceName('sample_inventory.csv');
    setSelectedSku(null);
    setUploadError(null);
  };

  const handleDownloadSampleTemplate = () => {
    const blob = new Blob([sampleCsvRaw], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sample_inventory.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleUpdateConfig = (patch: Partial<ModelConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleInspectSku = (sku: string) => {
    setSelectedSku(sku);
    setActiveTab('predictions');
  };

  const currentTabTitle = NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Overview';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Hidden CSV Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Upload Inventory CSV"
      />

      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-900/30 z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation (240px) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-60 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-200 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="h-14 px-5 border-b border-slate-200 flex items-center justify-between">
            <span className="text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Stockout Risk Predictor
            </span>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="p-3 space-y-1" aria-label="Dashboard sections">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Dataset Panel */}
        <div className="p-4 border-t border-slate-200 space-y-3 text-xs">
          <div>
            <div className="text-slate-500">Active Dataset</div>
            <div className="mt-0.5 font-mono font-medium text-slate-900 truncate" title={sourceName}>
              {sourceName}
            </div>
            <div className="mt-0.5 text-slate-500 tabular-nums">
              {predictions.length} SKUs · {config.nEstimators} RF trees
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadSampleTemplate}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Sample CSV Template
          </button>

          {sourceName !== 'sample_inventory.csv' && (
            <button
              type="button"
              onClick={handleResetSample}
              className="w-full text-center text-xs font-medium text-blue-700 hover:text-blue-800 py-1 cursor-pointer"
            >
              Reset to sample dataset
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Contextual breadcrumb left, 1 primary action right */}
        <header className="sticky top-0 z-20 h-14 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="font-medium text-slate-900 whitespace-nowrap">Inventory Analytics</span>
              <span aria-hidden="true">/</span>
              <span className="truncate">{currentTabTitle}</span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="hidden sm:inline font-mono text-slate-600 truncate">{sourceName}</span>
            </div>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Inventory CSV
            </button>
          </div>
        </header>

        {/* Workspace Viewport */}
        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">
          {uploadError && (
            <div className="mb-6 p-3.5 bg-red-50 border border-red-200 rounded-md flex items-center justify-between gap-4 text-xs text-red-700">
              <span>{uploadError}</span>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                className="font-medium underline whitespace-nowrap cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewView
              predictions={predictions}
              metrics={metrics}
              onInspectSku={handleInspectSku}
              onNavigateRestock={() => setActiveTab('restock')}
            />
          )}

          {activeTab === 'predictions' && (
            <PredictionsView
              predictions={predictions}
              selectedSku={selectedSku}
              onSelectSku={setSelectedSku}
            />
          )}

          {activeTab === 'restock' && (
            <RestockView
              predictions={predictions}
              config={config}
              onUpdateConfig={handleUpdateConfig}
            />
          )}

          {activeTab === 'model' && (
            <ModelPerformanceView
              metrics={metrics}
              config={config}
              hasGroundTruthLabels={parsedDataset.hasGroundTruthLabels}
              onUpdateConfig={handleUpdateConfig}
            />
          )}

          {activeTab === 'streamlit' && <StreamlitCodeView />}
        </main>
      </div>
    </div>
  );
}
