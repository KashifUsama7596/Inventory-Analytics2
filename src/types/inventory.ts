export type RiskCategory = 'High' | 'Medium' | 'Low';

export interface InventoryRecord {
  sku: string;
  productName: string;
  category: string;
  supplier: string;
  currentStock: number;
  reorderPoint: number;
  safetyStock: number;
  unitCost: number;
  unitPrice: number;
  dailySalesAvg: number;
  salesStd: number;
  leadTimeDays: number;
  openPoQty: number;
  weeklySales: number[]; // 8 weeks
  stockoutOccurred: 0 | 1;
  // Engineered features
  daysOfSupply: number;
  leadTimeDemand: number;
  stockToRopRatio: number;
  salesTrendPct: number;
}

export interface PredictedInventoryItem extends InventoryRecord {
  stockoutProbability: number; // 0..100
  riskCategory: RiskCategory;
  recommendedOrderQty: number;
  estimatedOrderCost: number;
  orderByDate: string;
  recommendedAction: 'Order Immediately' | 'Schedule This Week' | 'Monitor & Plan' | 'Adequate Stock';
}

export interface FeatureImportanceItem {
  featureKey: string;
  featureLabel: string;
  importance: number;
}

export interface ClassMetrics {
  label: string;
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

export interface ModelMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  rocAuc: number;
  confusionMatrix: [[number, number], [number, number]]; // [[TN, FP], [FN, TP]]
  classReport: ClassMetrics[];
  featureImportances: FeatureImportanceItem[];
  trainSamples: number;
  testSamples: number;
  oobAccuracyEstimate: number;
}

export interface ModelConfig {
  nEstimators: number;
  maxDepth: number;
  testSplitPct: number;
  highThresholdPct: number;
  mediumThresholdPct: number;
  targetCoverageDays: number;
}
