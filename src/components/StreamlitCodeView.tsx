import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import appPyRaw from '../../app.py?raw';
import requirementsTxtRaw from '../../requirements.txt?raw';
import streamlitConfigRaw from '../../.streamlit/config.toml?raw';
import sampleCsvRaw from '../../sample_inventory.csv?raw';

type FileKey = 'app.py' | 'requirements.txt' | '.streamlit/config.toml' | 'sample_inventory.csv';

const FILES: Record<FileKey, { label: string; content: string; downloadName: string; mime: string }> = {
  'app.py': {
    label: 'app.py',
    content: appPyRaw,
    downloadName: 'app.py',
    mime: 'text/x-python',
  },
  'requirements.txt': {
    label: 'requirements.txt',
    content: requirementsTxtRaw,
    downloadName: 'requirements.txt',
    mime: 'text/plain',
  },
  '.streamlit/config.toml': {
    label: '.streamlit/config.toml',
    content: streamlitConfigRaw,
    downloadName: 'config.toml',
    mime: 'text/plain',
  },
  'sample_inventory.csv': {
    label: 'sample_inventory.csv',
    content: sampleCsvRaw,
    downloadName: 'sample_inventory.csv',
    mime: 'text/csv',
  },
};

export function StreamlitCodeView() {
  const [activeFile, setActiveFile] = useState<FileKey>('app.py');
  const [copied, setCopied] = useState(false);

  const current = FILES[activeFile];

  const handleCopy = async () => {
    await navigator.clipboard.writeText(current.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = (key: FileKey) => {
    const file = FILES[key];
    const blob = new Blob([file.content], { type: `${file.mime};charset=utf-8;` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.downloadName;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Deployment Guide */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          Streamlit Community Cloud Deployment Files
        </h2>
        <p className="mt-1 text-xs text-slate-600 max-w-3xl">
          The complete Python, scikit-learn, and Plotly source code is included in this repository root.
          Push these files to a GitHub repository and deploy directly on Streamlit Community Cloud.
        </p>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
            <div className="font-semibold text-slate-900">01. Repository Structure</div>
            <p className="mt-1 text-slate-600">
              Keep <span className="font-mono">app.py</span>, <span className="font-mono">requirements.txt</span>,{' '}
              <span className="font-mono">sample_inventory.csv</span>, and{' '}
              <span className="font-mono">.streamlit/config.toml</span> in your repo root.
            </p>
          </div>
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
            <div className="font-semibold text-slate-900">02. Local Run Command</div>
            <p className="mt-1 font-mono text-slate-700">
              pip install -r requirements.txt
              <br />
              streamlit run app.py
            </p>
          </div>
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
            <div className="font-semibold text-slate-900">03. Streamlit Cloud</div>
            <p className="mt-1 text-slate-600">
              Visit <span className="font-mono">share.streamlit.io</span>, click New App, select your GitHub
              repository, and set main file path to <span className="font-mono">app.py</span>.
            </p>
          </div>
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
            <div className="font-semibold text-slate-900">04. Python Runtime</div>
            <p className="mt-1 text-slate-600">
              Compatible with Python 3.10–3.12 using scikit-learn RandomForestClassifier and Plotly 5.
            </p>
          </div>
        </div>
      </section>

      {/* Code Viewer */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
          <div className="flex flex-wrap items-center gap-1">
            {(Object.keys(FILES) as FileKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveFile(key)}
                className={`px-3 py-1.5 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeFile === key
                    ? 'bg-white text-slate-900 border border-slate-200 font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {FILES[key].label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => handleDownload(activeFile)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download {current.downloadName}
            </button>
          </div>
        </div>

        <pre className="p-4 overflow-x-auto max-h-[580px] text-xs leading-relaxed font-mono text-slate-800 bg-white">
          <code>{current.content}</code>
        </pre>
      </section>
    </div>
  );
}
