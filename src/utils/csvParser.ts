import { InventoryRecord } from '../types/inventory';

/**
 * RFC-4180 compliant CSV parser handling quoted fields, escaped quotes, and CRLF/LF.
 */
export function parseCsvText(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const cleaned = text.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { headers: [], rows: [] };
  }

  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) matrix.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) matrix.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== '')) {
    matrix.push(row);
  }

  if (matrix.length < 2) {
    return { headers: matrix[0] ?? [], rows: [] };
  }

  const headers = matrix[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const rows = matrix.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = cells[idx] ?? '';
    });
    return record;
  });

  return { headers, rows };
}

function getStringField(row: Record<string, string>, keys: string[], fallback: string): string {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== '') {
      return row[k];
    }
  }
  return fallback;
}

function getNumberField(row: Record<string, string>, keys: string[], fallback: number): number {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== '') {
      const cleaned = row[k].replace(/[$,%]/g, '').trim();
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed)) {
        return Math.max(0, parsed);
      }
    }
  }
  return fallback;
}

function seededNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function normalizeInventoryRows(csvText: string): {
  records: InventoryRecord[];
  hasGroundTruthLabels: boolean;
} {
  const { headers, rows } = parseCsvText(csvText);
  if (rows.length === 0) {
    throw new Error('CSV file contains no data rows. Ensure the file has a header row and at least one product.');
  }

  const hasLabelCol = headers.some((h) =>
    ['stockout_occurred', 'stockout', 'stocked_out', 'stockout_history'].includes(h)
  );

  const records: InventoryRecord[] = rows.map((row, idx) => {
    const sku = getStringField(row, ['sku', 'product_id', 'item_id', 'item_code'], `SKU-${1001 + idx}`);
    const productName = getStringField(row, ['product_name', 'name', 'item_name', 'title'], sku);
    const category = getStringField(row, ['category', 'dept', 'department'], 'General');
    const supplier = getStringField(row, ['supplier', 'vendor'], 'Primary Supplier');

    const currentStock = getNumberField(
      row,
      ['current_stock', 'stock', 'stock_on_hand', 'quantity', 'inventory', 'on_hand'],
      50
    );
    const dailySalesAvg = getNumberField(
      row,
      ['daily_sales_avg', 'avg_daily_sales', 'daily_demand', 'daily_sales'],
      6
    );
    const leadTimeDays = Math.max(1, Math.round(getNumberField(row, ['lead_time_days', 'lead_time'], 10)));
    const unitCost = getNumberField(row, ['unit_cost', 'cost'], 14.5);
    const unitPrice = getNumberField(row, ['unit_price', 'price'], Number((unitCost * 2.5).toFixed(2)));
    const openPoQty = getNumberField(row, ['open_po_qty', 'incoming_stock', 'on_order'], 0);
    const salesStd = getNumberField(
      row,
      ['sales_std', 'demand_std', 'std_dev'],
      Number((dailySalesAvg * 0.22).toFixed(2))
    );
    const safetyStock = Math.round(
      getNumberField(
        row,
        ['safety_stock'],
        Math.max(5, 1.65 * salesStd * Math.sqrt(leadTimeDays))
      )
    );
    const reorderPoint = Math.round(
      getNumberField(
        row,
        ['reorder_point', 'rop'],
        dailySalesAvg * leadTimeDays + safetyStock
      )
    );

    const weeklySales: number[] = [];
    for (let w = 1; w <= 8; w++) {
      const colVal = getNumberField(row, [`sales_w${w}`, `week_${w}`, `w${w}`], -1);
      if (colVal >= 0) {
        weeklySales.push(Math.round(colVal));
      } else {
        const base = dailySalesAvg * 7;
        const jitter = (seededNoise(idx * 17 + w * 31) - 0.5) * salesStd * 2.4;
        weeklySales.push(Math.max(1, Math.round(base + jitter)));
      }
    }

    const daysOfSupply = Number((currentStock / Math.max(dailySalesAvg, 0.1)).toFixed(1));
    const leadTimeDemand = Number((dailySalesAvg * leadTimeDays).toFixed(1));
    const stockToRopRatio = Number((currentStock / Math.max(reorderPoint, 1)).toFixed(2));

    const earlyAvg = Math.max(0.1, (weeklySales[0] + weeklySales[1] + weeklySales[2] + weeklySales[3]) / 4);
    const recentAvg = (weeklySales[4] + weeklySales[5] + weeklySales[6] + weeklySales[7]) / 4;
    const salesTrendPct = Number((((recentAvg - earlyAvg) / earlyAvg) * 100).toFixed(1));

    let stockoutOccurred: 0 | 1;
    if (hasLabelCol) {
      const rawLabel = getNumberField(
        row,
        ['stockout_occurred', 'stockout', 'stocked_out', 'stockout_history'],
        0
      );
      stockoutOccurred = rawLabel >= 0.5 ? 1 : 0;
    } else {
      const effectiveStock = currentStock + openPoQty;
      const demandBuffer = leadTimeDemand + 0.5 * safetyStock;
      stockoutOccurred = effectiveStock < demandBuffer || daysOfSupply < leadTimeDays ? 1 : 0;
    }

    return {
      sku,
      productName,
      category,
      supplier,
      currentStock,
      reorderPoint,
      safetyStock,
      unitCost,
      unitPrice,
      dailySalesAvg,
      salesStd,
      leadTimeDays,
      openPoQty,
      weeklySales,
      stockoutOccurred,
      daysOfSupply,
      leadTimeDemand,
      stockToRopRatio,
      salesTrendPct,
    };
  });

  return { records, hasGroundTruthLabels: hasLabelCol };
}

export function serializeRestockCsv(rows: Array<Record<string, string | number>>): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const escapeCell = (val: string | number) => {
    const s = String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escapeCell(r[h] ?? '')).join(',')),
  ];
  return lines.join('\n');
}
