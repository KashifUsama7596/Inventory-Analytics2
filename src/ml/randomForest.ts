import {
  FeatureImportanceItem,
  InventoryRecord,
  ModelConfig,
  ModelMetrics,
  PredictedInventoryItem,
  RiskCategory,
} from '../types/inventory';

interface FeatureSpec {
  key: keyof Pick<
    InventoryRecord,
    | 'currentStock'
    | 'dailySalesAvg'
    | 'salesStd'
    | 'leadTimeDays'
    | 'reorderPoint'
    | 'safetyStock'
    | 'openPoQty'
    | 'daysOfSupply'
    | 'leadTimeDemand'
    | 'stockToRopRatio'
    | 'salesTrendPct'
  >;
  label: string;
}

const FEATURES: FeatureSpec[] = [
  { key: 'currentStock', label: 'Current Stock' },
  { key: 'dailySalesAvg', label: 'Daily Sales Avg' },
  { key: 'salesStd', label: 'Sales Volatility (Std)' },
  { key: 'leadTimeDays', label: 'Lead Time (Days)' },
  { key: 'reorderPoint', label: 'Reorder Point' },
  { key: 'safetyStock', label: 'Safety Stock' },
  { key: 'openPoQty', label: 'Open PO Quantity' },
  { key: 'daysOfSupply', label: 'Days of Supply' },
  { key: 'leadTimeDemand', label: 'Lead-Time Demand' },
  { key: 'stockToRopRatio', label: 'Stock / Reorder Point' },
  { key: 'salesTrendPct', label: 'Sales Trend (%)' },
];

function extractFeatureVector(record: InventoryRecord): number[] {
  return FEATURES.map((f) => record[f.key]);
}

class SeededRng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0 || 42;
  }
  next(): number {
    // Mulberry32 PRNG
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(maxExclusive: number): number {
    return Math.floor(this.next() * maxExclusive);
  }
  normal(mean = 0, std = 1): number {
    const u1 = Math.max(1e-7, this.next());
    const u2 = this.next();
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + std * z;
  }
}

interface TreeNode {
  isLeaf: boolean;
  probPositive: number;
  featureIdx?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

function giniImpurity(posWeight: number, negWeight: number): number {
  const total = posWeight + negWeight;
  if (total <= 0) return 0;
  const p1 = posWeight / total;
  const p0 = negWeight / total;
  return 1 - (p1 * p1 + p0 * p0);
}

function buildDecisionTree(
  X: number[][],
  y: number[],
  weights: number[],
  indices: number[],
  depth: number,
  maxDepth: number,
  minSamplesLeaf: number,
  maxFeatures: number,
  rng: SeededRng,
  featureImportanceAccum: number[]
): TreeNode {
  let posW = 0;
  let negW = 0;
  for (const idx of indices) {
    if (y[idx] === 1) posW += weights[idx];
    else negW += weights[idx];
  }
  const totalW = posW + negW;
  const probPositive = totalW > 0 ? posW / totalW : 0.5;

  if (depth >= maxDepth || indices.length < minSamplesLeaf * 2 || posW === 0 || negW === 0) {
    return { isLeaf: true, probPositive };
  }

  const parentGini = giniImpurity(posW, negW);

  // Sample subset of features (sqrt(n_features))
  const featurePool = Array.from({ length: FEATURES.length }, (_, i) => i);
  for (let i = featurePool.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [featurePool[i], featurePool[j]] = [featurePool[j], featurePool[i]];
  }
  const candidateFeatures = featurePool.slice(0, maxFeatures);

  let bestGain = 0;
  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLeft: number[] = [];
  let bestRight: number[] = [];

  for (const fIdx of candidateFeatures) {
    const sorted = [...indices].sort((a, b) => X[a][fIdx] - X[b][fIdx]);
    let leftPos = 0;
    let leftNeg = 0;

    for (let i = 0; i < sorted.length - 1; i++) {
      const idx = sorted[i];
      if (y[idx] === 1) leftPos += weights[idx];
      else leftNeg += weights[idx];

      const nextIdx = sorted[i + 1];
      if (X[idx][fIdx] === X[nextIdx][fIdx]) continue;
      if (i + 1 < minSamplesLeaf || sorted.length - (i + 1) < minSamplesLeaf) continue;

      const rightPos = posW - leftPos;
      const rightNeg = negW - leftNeg;
      const leftW = leftPos + leftNeg;
      const rightW = rightPos + rightNeg;

      const weightedChildGini =
        (leftW / totalW) * giniImpurity(leftPos, leftNeg) +
        (rightW / totalW) * giniImpurity(rightPos, rightNeg);
      const gain = parentGini - weightedChildGini;

      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = fIdx;
        bestThreshold = (X[idx][fIdx] + X[nextIdx][fIdx]) / 2;
      }
    }
  }

  if (bestFeature === -1 || bestGain <= 1e-7) {
    return { isLeaf: true, probPositive };
  }

  featureImportanceAccum[bestFeature] += bestGain * totalW;

  bestLeft = [];
  bestRight = [];
  for (const idx of indices) {
    if (X[idx][bestFeature] <= bestThreshold) bestLeft.push(idx);
    else bestRight.push(idx);
  }

  if (bestLeft.length === 0 || bestRight.length === 0) {
    return { isLeaf: true, probPositive };
  }

  return {
    isLeaf: false,
    probPositive,
    featureIdx: bestFeature,
    threshold: bestThreshold,
    left: buildDecisionTree(
      X,
      y,
      weights,
      bestLeft,
      depth + 1,
      maxDepth,
      minSamplesLeaf,
      maxFeatures,
      rng,
      featureImportanceAccum
    ),
    right: buildDecisionTree(
      X,
      y,
      weights,
      bestRight,
      depth + 1,
      maxDepth,
      minSamplesLeaf,
      maxFeatures,
      rng,
      featureImportanceAccum
    ),
  };
}

function predictTree(node: TreeNode, x: number[]): number {
  let curr = node;
  while (!curr.isLeaf && curr.featureIdx !== undefined && curr.threshold !== undefined) {
    curr = x[curr.featureIdx] <= curr.threshold ? curr.left! : curr.right!;
  }
  return curr.probPositive;
}

function buildAugmentedDataset(records: InventoryRecord[], rng: SeededRng): { X: number[][]; y: number[] } {
  const X: number[][] = records.map(extractFeatureVector);
  const y: number[] = records.map((r) => r.stockoutOccurred);

  const uniqueClasses = new Set(y).size;
  if (records.length >= 120 && uniqueClasses === 2) {
    return { X, y };
  }

  const multiplier = Math.max(4, Math.ceil(160 / Math.max(records.length, 1)));
  for (let m = 0; m < multiplier; m++) {
    for (let i = 0; i < records.length; i++) {
      const base = records[rng.int(records.length)];
      const currentStock = Math.max(1, base.currentStock * rng.normal(1.0, 0.16));
      const dailySalesAvg = Math.max(0.5, base.dailySalesAvg * rng.normal(1.0, 0.12));
      const daysOfSupply = currentStock / Math.max(dailySalesAvg, 0.1);
      const leadTimeDemand = dailySalesAvg * base.leadTimeDays;
      const stockToRopRatio = currentStock / Math.max(base.reorderPoint, 1);

      const augRecord: InventoryRecord = {
        ...base,
        currentStock,
        dailySalesAvg,
        daysOfSupply,
        leadTimeDemand,
        stockToRopRatio,
      };

      const effectiveStock = currentStock + base.openPoQty;
      const threshold = leadTimeDemand + 0.45 * base.safetyStock;
      const label = effectiveStock < threshold || daysOfSupply < base.leadTimeDays ? 1 : 0;

      X.push(extractFeatureVector(augRecord));
      y.push(label);
    }
  }

  return { X, y };
}

function computeRocAuc(yTrue: number[], yProb: number[]): number {
  const pairs = yTrue.map((y, idx) => ({ y, p: yProb[idx] })).sort((a, b) => b.p - a.p);
  const totalPos = yTrue.filter((v) => v === 1).length;
  const totalNeg = yTrue.length - totalPos;
  if (totalPos === 0 || totalNeg === 0) return 0.5;

  let tp = 0;
  let fp = 0;
  let prevTp = 0;
  let prevFp = 0;
  let auc = 0;
  let prevProb = Infinity;

  for (const item of pairs) {
    if (item.p !== prevProb) {
      auc += ((fp - prevFp) * (tp + prevTp)) / 2;
      prevProb = item.p;
      prevTp = tp;
      prevFp = fp;
    }
    if (item.y === 1) tp++;
    else fp++;
  }
  auc += ((fp - prevFp) * (tp + prevTp)) / 2;
  return auc / (totalPos * totalNeg);
}

export function trainAndPredictRandomForest(
  records: InventoryRecord[],
  config: ModelConfig
): {
  predictions: PredictedInventoryItem[];
  metrics: ModelMetrics;
} {
  const rng = new SeededRng(42);
  const { X, y } = buildAugmentedDataset(records, rng);

  // Stratified train/test split
  const posIndices: number[] = [];
  const negIndices: number[] = [];
  y.forEach((label, idx) => {
    if (label === 1) posIndices.push(idx);
    else negIndices.push(idx);
  });

  const shuffle = (arr: number[]) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  };
  shuffle(posIndices);
  shuffle(negIndices);

  const testRatio = config.testSplitPct / 100;
  const posTestCount = Math.max(1, Math.round(posIndices.length * testRatio));
  const negTestCount = Math.max(1, Math.round(negIndices.length * testRatio));

  const testIndices = [...posIndices.slice(0, posTestCount), ...negIndices.slice(0, negTestCount)];
  const trainIndices = [...posIndices.slice(posTestCount), ...negIndices.slice(negTestCount)];

  // Balanced class weights
  const trainPos = trainIndices.filter((i) => y[i] === 1).length;
  const trainNeg = trainIndices.length - trainPos;
  const weightPos = trainPos > 0 ? trainIndices.length / (2 * trainPos) : 1;
  const weightNeg = trainNeg > 0 ? trainIndices.length / (2 * trainNeg) : 1;
  const weights = y.map((label) => (label === 1 ? weightPos : weightNeg));

  const maxFeatures = Math.max(2, Math.round(Math.sqrt(FEATURES.length)));
  const featureImportancesAccum = new Array(FEATURES.length).fill(0);
  const trees: TreeNode[] = [];
  const oobVotes = new Map<number, { sum: number; count: number }>();

  for (let t = 0; t < config.nEstimators; t++) {
    const bootstrapSample: number[] = [];
    const inBagSet = new Set<number>();
    for (let i = 0; i < trainIndices.length; i++) {
      const picked = trainIndices[rng.int(trainIndices.length)];
      bootstrapSample.push(picked);
      inBagSet.add(picked);
    }

    const tree = buildDecisionTree(
      X,
      y,
      weights,
      bootstrapSample,
      0,
      config.maxDepth,
      2,
      maxFeatures,
      rng,
      featureImportancesAccum
    );
    trees.push(tree);

    for (const idx of trainIndices) {
      if (!inBagSet.has(idx)) {
        const pred = predictTree(tree, X[idx]);
        const current = oobVotes.get(idx) ?? { sum: 0, count: 0 };
        current.sum += pred;
        current.count += 1;
        oobVotes.set(idx, current);
      }
    }
  }

  let oobCorrect = 0;
  let oobTotal = 0;
  oobVotes.forEach((v, idx) => {
    const predClass = v.sum / v.count >= 0.5 ? 1 : 0;
    if (predClass === y[idx]) oobCorrect++;
    oobTotal++;
  });

  // Evaluate on validation split
  const yTest = testIndices.map((i) => y[i]);
  const yTestProbs = testIndices.map((i) => {
    const sum = trees.reduce((acc, tree) => acc + predictTree(tree, X[i]), 0);
    return sum / trees.length;
  });
  const yTestPred = yTestProbs.map((p) => (p >= 0.5 ? 1 : 0));

  let tn = 0;
  let fp = 0;
  let fn = 0;
  let tp = 0;
  for (let i = 0; i < yTest.length; i++) {
    if (yTest[i] === 0 && yTestPred[i] === 0) tn++;
    else if (yTest[i] === 0 && yTestPred[i] === 1) fp++;
    else if (yTest[i] === 1 && yTestPred[i] === 0) fn++;
    else tp++;
  }

  const accuracy = yTest.length > 0 ? (tp + tn) / yTest.length : 0;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const rocAuc = computeRocAuc(yTest, yTestProbs);

  const negPrecision = tn + fn > 0 ? tn / (tn + fn) : 0;
  const negRecall = tn + fp > 0 ? tn / (tn + fp) : 0;
  const negF1 = negPrecision + negRecall > 0 ? (2 * negPrecision * negRecall) / (negPrecision + negRecall) : 0;

  const totalImp = featureImportancesAccum.reduce((a, b) => a + b, 0) || 1;
  const featureImportances: FeatureImportanceItem[] = FEATURES.map((f, idx) => ({
    featureKey: f.key,
    featureLabel: f.label,
    importance: featureImportancesAccum[idx] / totalImp,
  })).sort((a, b) => a.importance - b.importance);

  // Predict on actual catalog records
  const highThresh = config.highThresholdPct / 100;
  const medThresh = config.mediumThresholdPct / 100;
  const today = new Date();

  const predictions: PredictedInventoryItem[] = records.map((rec) => {
    const vec = extractFeatureVector(rec);
    const prob = trees.reduce((acc, tree) => acc + predictTree(tree, vec), 0) / trees.length;
    const stockoutProbability = Number((prob * 100).toFixed(1));

    let riskCategory: RiskCategory = 'Low';
    if (prob >= highThresh) riskCategory = 'High';
    else if (prob >= medThresh) riskCategory = 'Medium';

    const targetStock =
      rec.dailySalesAvg * (rec.leadTimeDays + config.targetCoverageDays) + rec.safetyStock;
    const netAvailable = rec.currentStock + rec.openPoQty;
    const recommendedOrderQty = Math.max(0, Math.ceil(targetStock - netAvailable));
    const estimatedOrderCost = Number((recommendedOrderQty * rec.unitCost).toFixed(2));

    const bufferDays = Math.max(0, Math.floor(rec.daysOfSupply - rec.leadTimeDays));
    const orderDate = new Date(today.getTime() + bufferDays * 86400000);
    const orderByDate = orderDate.toISOString().slice(0, 10);

    let recommendedAction: PredictedInventoryItem['recommendedAction'] = 'Adequate Stock';
    if (riskCategory === 'High' && recommendedOrderQty > 0) {
      recommendedAction = 'Order Immediately';
    } else if (riskCategory === 'Medium' && recommendedOrderQty > 0) {
      recommendedAction = 'Schedule This Week';
    } else if (recommendedOrderQty > 0) {
      recommendedAction = 'Monitor & Plan';
    }

    return {
      ...rec,
      stockoutProbability,
      riskCategory,
      recommendedOrderQty,
      estimatedOrderCost,
      orderByDate,
      recommendedAction,
    };
  });

  return {
    predictions,
    metrics: {
      accuracy,
      precision,
      recall,
      f1,
      rocAuc,
      confusionMatrix: [
        [tn, fp],
        [fn, tp],
      ],
      classReport: [
        {
          label: 'No Stockout (0)',
          precision: negPrecision,
          recall: negRecall,
          f1: negF1,
          support: tn + fp,
        },
        {
          label: 'Stockout (1)',
          precision,
          recall,
          f1,
          support: tp + fn,
        },
      ],
      featureImportances,
      trainSamples: trainIndices.length,
      testSamples: testIndices.length,
      oobAccuracyEstimate: oobTotal > 0 ? oobCorrect / oobTotal : accuracy,
    },
  };
}
