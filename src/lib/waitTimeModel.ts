export type VisitType = 'routine' | 'follow_up' | 'new_patient' | 'lab_work' | 'urgent';

export interface DoctorProfile {
  id: string;
  name: string;
  specialty: string;
  speedFactor: number; // < 1 faster, > 1 thorough/slower
}

export interface HistoricalConsultation {
  doctorId: string;
  visitType: VisitType;
  hour: number; // 0..23
  dayOfWeek: number; // 0 (Sun)..6 (Sat)
  queueDepth: number; // people ahead at start
  durationMinutes: number;
  timestamp: number;
}

export interface WaitPredictionInput {
  peopleAhead: number;
  doctorId?: string;
  visitType?: VisitType;
  timestamp?: Date | number;
  clinicBaseMinutes?: number;
  extraRecords?: HistoricalConsultation[];
}

export interface WaitPrediction {
  expectedMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  rangeLabel: string;
  perPatientMinutes: number;
  naiveMinutes: number;
  confidencePercent: number;
  doctorName: string;
  visitTypeLabel: string;
  timeWindowLabel: string;
  dayLabel: string;
}

export interface AccuracyStats {
  maeMinutes: number;
  rmseMinutes: number;
  withinFiveMinPct: number;
}

export interface ModelBenchmarkMetrics {
  sampleCount: number;
  trainCount: number;
  testCount: number;
  ml: AccuracyStats;
  naive: AccuracyStats;
  maeImprovementPct: number;
  rmseImprovementPct: number;
  intervalCoveragePct: number;
  residualStdMinutes: number;
  featureSummary: {
    doctors: { id: string; name: string; specialty: string; avgMinutes: number }[];
    visitTypes: { type: VisitType; label: string; avgMinutes: number }[];
    timeWindows: { label: string; avgMinutes: number }[];
    days: { label: string; avgMinutes: number }[];
  };
}

export const DOCTORS: DoctorProfile[] = [
  { id: 'dr-sharma', name: 'Dr. A. Sharma', specialty: 'General Medicine', speedFactor: 0.92 },
  { id: 'dr-nair', name: 'Dr. R. Nair', specialty: 'Internal & Chronic Care', speedFactor: 1.18 },
  { id: 'dr-patel', name: 'Dr. M. Patel', specialty: 'Pediatrics & Family', speedFactor: 1.04 },
  { id: 'dr-iyer', name: 'Dr. S. Iyer', specialty: 'Diagnostics & Triage', speedFactor: 0.78 },
];

export const VISIT_TYPES: { type: VisitType; label: string; baseMultiplier: number }[] = [
  { type: 'follow_up', label: 'Follow-up Check', baseMultiplier: 0.72 },
  { type: 'lab_work', label: 'Lab / Sample Review', baseMultiplier: 0.62 },
  { type: 'routine', label: 'Routine Consultation', baseMultiplier: 1.0 },
  { type: 'new_patient', label: 'New Patient Intake', baseMultiplier: 1.48 },
  { type: 'urgent', label: 'Urgent / Complex Case', baseMultiplier: 1.72 },
];

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleNormal(rand: () => number): number {
  const u1 = Math.max(1e-7, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Generates deterministic historical consultation durations across doctors,
 * hours of day, days of week, and visit types so the model can be trained and
 * evaluated out-of-sample even before live clinic logs accumulate.
 */
function buildSyntheticHistory(count = 360): HistoricalConsultation[] {
  const rand = mulberry32(20261213);
  const baseAnchor = Date.UTC(2026, 10, 1, 8, 0, 0);
  const records: HistoricalConsultation[] = [];

  for (let i = 0; i < count; i++) {
    const dayOffset = Math.floor((i / count) * 40);
    const hour = 8 + Math.floor(rand() * 12); // 08:00 - 19:59
    const ts = baseAnchor + dayOffset * 86400000 + hour * 3600000 + Math.floor(rand() * 3600000);
    const dt = new Date(ts);
    const dayOfWeek = dt.getUTCDay();

    const doctor = DOCTORS[Math.floor(rand() * DOCTORS.length)];
    const visitPick = rand();
    const visitInfo =
      visitPick < 0.28
        ? VISIT_TYPES[2] // routine
        : visitPick < 0.54
          ? VISIT_TYPES[0] // follow_up
          : visitPick < 0.72
            ? VISIT_TYPES[1] // lab_work
            : visitPick < 0.9
              ? VISIT_TYPES[3] // new_patient
              : VISIT_TYPES[4]; // urgent

    const queueDepth = Math.floor(rand() * 8);

    // Realistic underlying consultation dynamics
    const isMorningPeak = hour >= 9 && hour <= 11 ? 1.16 : 1.0;
    const isEveningRush = hour >= 17 && hour <= 19 ? 1.18 : 1.0;
    const isAfternoonLull = hour >= 13 && hour <= 15 ? 0.91 : 1.0;
    const isMonday = dayOfWeek === 1 ? 1.17 : 1.0;
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6 ? 1.12 : 1.0;
    const loadPressure = 1 + Math.min(queueDepth, 7) * 0.025;

    const meanDuration =
      9.2 *
      doctor.speedFactor *
      visitInfo.baseMultiplier *
      isMorningPeak *
      isEveningRush *
      isAfternoonLull *
      isMonday *
      isWeekend *
      loadPressure;

    const noisy = meanDuration + sampleNormal(rand) * 1.45;
    const durationMinutes = Number(Math.max(2.5, Math.min(35, noisy)).toFixed(2));

    records.push({
      doctorId: doctor.id,
      visitType: visitInfo.type,
      hour,
      dayOfWeek,
      queueDepth,
      durationMinutes,
      timestamp: ts,
    });
  }

  return records.sort((a, b) => a.timestamp - b.timestamp);
}

function encodeFeatures(input: {
  doctorId: string;
  visitType: VisitType;
  hour: number;
  dayOfWeek: number;
  queueDepth: number;
}): number[] {
  const hourAngle = (2 * Math.PI * input.hour) / 24;
  const dayAngle = (2 * Math.PI * input.dayOfWeek) / 7;
  const isMorningPeak = input.hour >= 9 && input.hour <= 11 ? 1 : 0;
  const isEveningRush = input.hour >= 17 && input.hour <= 19 ? 1 : 0;
  const isMonday = input.dayOfWeek === 1 ? 1 : 0;
  const isWeekend = input.dayOfWeek === 0 || input.dayOfWeek === 6 ? 1 : 0;
  const normalizedLoad = Math.min(input.queueDepth, 10) / 10;

  // One-hot encodings (skip reference category for full rank; Ridge handles collinearity cleanly)
  const docFeatures = DOCTORS.slice(1).map((d) => (input.doctorId === d.id ? 1 : 0));
  const visitFeatures = VISIT_TYPES.slice(1).map((v) => (input.visitType === v.type ? 1 : 0));

  return [
    1, // intercept
    ...docFeatures,
    ...visitFeatures,
    Math.sin(hourAngle),
    Math.cos(hourAngle),
    isMorningPeak,
    isEveningRush,
    Math.sin(dayAngle),
    Math.cos(dayAngle),
    isMonday,
    isWeekend,
    normalizedLoad,
  ];
}

function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

/**
 * Solves (X^T X + lambda * I) w = X^T y via Gaussian elimination with partial pivoting.
 */
function fitRidgeRegression(features: number[][], targets: number[], lambda = 0.75): number[] {
  const n = features.length;
  const p = features[0].length;

  const a: number[][] = Array.from({ length: p }, () => Array(p).fill(0));
  const b: number[] = Array(p).fill(0);

  for (let row = 0; row < n; row++) {
    const x = features[row];
    const y = targets[row];
    for (let i = 0; i < p; i++) {
      b[i] += x[i] * y;
      for (let j = i; j < p; j++) {
        a[i][j] += x[i] * x[j];
      }
    }
  }

  for (let i = 0; i < p; i++) {
    for (let j = 0; j < i; j++) {
      a[i][j] = a[j][i];
    }
    // Do not penalize the intercept term
    if (i > 0) a[i][i] += lambda;
  }

  // Augment [A | b]
  const aug = a.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < p; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let r = col + 1; r < p; r++) {
      const val = Math.abs(aug[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }

    const pivot = aug[col][col] || 1e-8;
    for (let j = col; j <= p; j++) aug[col][j] /= pivot;

    for (let r = 0; r < p; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      for (let j = col; j <= p; j++) {
        aug[r][j] -= factor * aug[col][j];
      }
    }
  }

  return aug.map((row) => row[p]);
}

function summarizeErrors(preds: number[], actuals: number[]): AccuracyStats {
  const n = actuals.length || 1;
  let absSum = 0;
  let sqSum = 0;
  let within5 = 0;

  for (let i = 0; i < actuals.length; i++) {
    const err = Math.abs(preds[i] - actuals[i]);
    absSum += err;
    sqSum += err * err;
    if (err <= 5) within5++;
  }

  return {
    maeMinutes: Number((absSum / n).toFixed(2)),
    rmseMinutes: Number(Math.sqrt(sqSum / n).toFixed(2)),
    withinFiveMinPct: Number(((within5 / n) * 100).toFixed(1)),
  };
}

interface TrainedArtifact {
  weights: number[];
  residualStd: number;
  globalMean: number;
  metrics: ModelBenchmarkMetrics;
}

function trainAndEvaluate(extraRecords: HistoricalConsultation[] = []): TrainedArtifact {
  const baseRecords = buildSyntheticHistory(360);
  const allRecords = [...baseRecords, ...extraRecords].sort((a, b) => a.timestamp - b.timestamp);

  const splitIdx = Math.max(20, Math.floor(allRecords.length * 0.8));
  const trainSet = allRecords.slice(0, splitIdx);
  const testSet = allRecords.slice(splitIdx);

  const trainX = trainSet.map((r) => encodeFeatures(r));
  const trainY = trainSet.map((r) => r.durationMinutes);
  const trainWeights = fitRidgeRegression(trainX, trainY, 0.75);

  const trainGlobalMean = trainY.reduce((s, v) => s + v, 0) / trainY.length;

  // Evaluate on multi-patient queue scenarios (1..5 people ahead) from held-out consultations
  // so MAE/RMSE reflects real queue wait prediction accuracy vs. "people ahead * avg time".
  const mlQueuePreds: number[] = [];
  const naiveQueuePreds: number[] = [];
  const actualQueueWaits: number[] = [];
  const perVisitResiduals: number[] = [];

  for (const r of testSet) {
    const singlePred = Math.max(2, dot(trainWeights, encodeFeatures(r)));
    perVisitResiduals.push(r.durationMinutes - singlePred);
  }

  const residualVar =
    perVisitResiduals.reduce((s, e) => s + e * e, 0) / Math.max(1, perVisitResiduals.length - 1);
  const residualStd = Math.max(1.2, Math.sqrt(residualVar));

  let covered = 0;
  const windowSize = 4;
  for (let i = 0; i + windowSize <= testSet.length; i += 2) {
    const slice = testSet.slice(i, i + windowSize);
    const actualWait = slice.reduce((s, item) => s + item.durationMinutes, 0);
    const mlWait = slice.reduce(
      (s, item) => s + Math.max(2, dot(trainWeights, encodeFeatures(item))),
      0
    );
    const naiveWait = slice.length * trainGlobalMean;

    const halfWidth = 1.44 * Math.sqrt(slice.length) * residualStd; // ~85% prediction interval
    if (actualWait >= mlWait - halfWidth && actualWait <= mlWait + halfWidth) {
      covered++;
    }

    mlQueuePreds.push(mlWait);
    naiveQueuePreds.push(naiveWait);
    actualQueueWaits.push(actualWait);
  }

  const mlStats = summarizeErrors(mlQueuePreds, actualQueueWaits);
  const naiveStats = summarizeErrors(naiveQueuePreds, actualQueueWaits);

  // Refit final production weights on 100% of records
  const fullX = allRecords.map((r) => encodeFeatures(r));
  const fullY = allRecords.map((r) => r.durationMinutes);
  const finalWeights = fitRidgeRegression(fullX, fullY, 0.75);
  const globalMean = fullY.reduce((s, v) => s + v, 0) / fullY.length;

  const avgBy = <K extends string>(items: HistoricalConsultation[], keyFn: (r: HistoricalConsultation) => K) => {
    const buckets = new Map<K, { sum: number; count: number }>();
    for (const item of items) {
      const k = keyFn(item);
      const cur = buckets.get(k) || { sum: 0, count: 0 };
      cur.sum += item.durationMinutes;
      cur.count += 1;
      buckets.set(k, cur);
    }
    return buckets;
  };

  const docBuckets = avgBy(allRecords, (r) => r.doctorId);
  const visitBuckets = avgBy(allRecords, (r) => r.visitType);
  const dayBuckets = avgBy(allRecords, (r) => String(r.dayOfWeek));
  const timeBuckets = avgBy(allRecords, (r) =>
    r.hour < 12 ? 'Morning (8–12)' : r.hour < 17 ? 'Afternoon (12–17)' : 'Evening (17–20)'
  );

  const maeImprovementPct =
    naiveStats.maeMinutes > 0
      ? Number((((naiveStats.maeMinutes - mlStats.maeMinutes) / naiveStats.maeMinutes) * 100).toFixed(1))
      : 0;
  const rmseImprovementPct =
    naiveStats.rmseMinutes > 0
      ? Number((((naiveStats.rmseMinutes - mlStats.rmseMinutes) / naiveStats.rmseMinutes) * 100).toFixed(1))
      : 0;
  const intervalCoveragePct = Number(
    ((covered / Math.max(1, actualQueueWaits.length)) * 100).toFixed(1)
  );

  return {
    weights: finalWeights,
    residualStd,
    globalMean,
    metrics: {
      sampleCount: allRecords.length,
      trainCount: trainSet.length,
      testCount: testSet.length,
      ml: mlStats,
      naive: naiveStats,
      maeImprovementPct,
      rmseImprovementPct,
      intervalCoveragePct,
      residualStdMinutes: Number(residualStd.toFixed(2)),
      featureSummary: {
        doctors: DOCTORS.map((d) => {
          const b = docBuckets.get(d.id);
          return {
            id: d.id,
            name: d.name,
            specialty: d.specialty,
            avgMinutes: Number(((b?.sum ?? 0) / Math.max(1, b?.count ?? 1)).toFixed(1)),
          };
        }),
        visitTypes: VISIT_TYPES.map((v) => {
          const b = visitBuckets.get(v.type);
          return {
            type: v.type,
            label: v.label,
            avgMinutes: Number(((b?.sum ?? 0) / Math.max(1, b?.count ?? 1)).toFixed(1)),
          };
        }),
        timeWindows: (['Morning (8–12)', 'Afternoon (12–17)', 'Evening (17–20)'] as const).map((label) => {
          const b = timeBuckets.get(label);
          return {
            label,
            avgMinutes: Number(((b?.sum ?? 0) / Math.max(1, b?.count ?? 1)).toFixed(1)),
          };
        }),
        days: DAY_NAMES.map((label, idx) => {
          const b = dayBuckets.get(String(idx));
          return {
            label,
            avgMinutes: Number(((b?.sum ?? 0) / Math.max(1, b?.count ?? 1)).toFixed(1)),
          };
        }),
      },
    },
  };
}

let cachedDefaultArtifact: TrainedArtifact | null = null;

function getTrainedArtifact(extraRecords?: HistoricalConsultation[]): TrainedArtifact {
  if (extraRecords && extraRecords.length > 0) {
    return trainAndEvaluate(extraRecords);
  }
  if (!cachedDefaultArtifact) {
    cachedDefaultArtifact = trainAndEvaluate();
  }
  return cachedDefaultArtifact;
}

function getTimeWindowLabel(hour: number): string {
  if (hour >= 9 && hour <= 11) return 'Morning Peak';
  if (hour >= 12 && hour <= 16) return 'Midday / Afternoon';
  if (hour >= 17 && hour <= 19) return 'Evening Rush';
  return 'Off-Peak Hours';
}

export function predictQueueWait(input: WaitPredictionInput): WaitPrediction {
  const peopleAhead = Math.max(0, Math.round(input.peopleAhead));
  const doctor = DOCTORS.find((d) => d.id === input.doctorId) || DOCTORS[0];
  const visitInfo = VISIT_TYPES.find((v) => v.type === input.visitType) || VISIT_TYPES[2];
  const now = input.timestamp instanceof Date ? input.timestamp : new Date(input.timestamp ?? Date.now());

  const artifact = getTrainedArtifact(input.extraRecords);
  const clinicScale =
    input.clinicBaseMinutes && input.clinicBaseMinutes > 0
      ? Math.max(0.55, Math.min(1.8, input.clinicBaseMinutes / artifact.globalMean))
      : 1;

  const startHour = now.getHours();
  const dayOfWeek = now.getDay();

  if (peopleAhead === 0) {
    return {
      expectedMinutes: 0,
      minMinutes: 0,
      maxMinutes: 2,
      rangeLabel: '0–2 min',
      perPatientMinutes: Number(
        (
          Math.max(
            2,
            dot(
              artifact.weights,
              encodeFeatures({
                doctorId: doctor.id,
                visitType: visitInfo.type,
                hour: startHour,
                dayOfWeek,
                queueDepth: 0,
              })
            )
          ) * clinicScale
        ).toFixed(1)
      ),
      naiveMinutes: 0,
      confidencePercent: 85,
      doctorName: doctor.name,
      visitTypeLabel: visitInfo.label,
      timeWindowLabel: getTimeWindowLabel(startHour),
      dayLabel: DAY_NAMES[dayOfWeek],
    };
  }

  // Roll forward consultation time across each patient ahead in line so time-of-day shifts naturally
  let cumulativeMinutes = 0;
  for (let i = 0; i < peopleAhead; i++) {
    const projectedDate = new Date(now.getTime() + cumulativeMinutes * 60000);
    const stepHour = projectedDate.getHours();
    const stepDay = projectedDate.getDay();

    // Ahead patients are a realistic mix around the clinic's doctor; the final slot reflects the chosen visit type
    const stepVisit = i === peopleAhead - 1 ? visitInfo.type : VISIT_TYPES[2].type;
    const rawPerPatient = Math.max(
      2,
      dot(
        artifact.weights,
        encodeFeatures({
          doctorId: doctor.id,
          visitType: stepVisit,
          hour: stepHour,
          dayOfWeek: stepDay,
          queueDepth: peopleAhead - i,
        })
      )
    );
    cumulativeMinutes += rawPerPatient * clinicScale;
  }

  const expectedMinutes = Math.max(1, Math.round(cumulativeMinutes));
  const perPatientMinutes = Number((cumulativeMinutes / peopleAhead).toFixed(1));
  const halfWidth = Math.max(2, Math.round(1.44 * Math.sqrt(peopleAhead) * artifact.residualStd * clinicScale));
  const minMinutes = Math.max(1, expectedMinutes - halfWidth);
  const maxMinutes = Math.max(minMinutes + 2, expectedMinutes + halfWidth);
  const naiveBase = input.clinicBaseMinutes && input.clinicBaseMinutes > 0 ? input.clinicBaseMinutes : artifact.globalMean;

  return {
    expectedMinutes,
    minMinutes,
    maxMinutes,
    rangeLabel: `${minMinutes}–${maxMinutes} min`,
    perPatientMinutes,
    naiveMinutes: Math.round(peopleAhead * naiveBase),
    confidencePercent: 85,
    doctorName: doctor.name,
    visitTypeLabel: visitInfo.label,
    timeWindowLabel: getTimeWindowLabel(startHour),
    dayLabel: DAY_NAMES[dayOfWeek],
  };
}

export function getWaitModelBenchmark(extraRecords?: HistoricalConsultation[]): ModelBenchmarkMetrics {
  return getTrainedArtifact(extraRecords).metrics;
}

/**
 * Extracts completed consultation durations from historical Supabase queue_events
 * (pairs check_in -> check_out for the same user & clinic within a single day).
 */
export function extractDurationsFromQueueEvents(
  events: { user_id: string; location_id: string; event_type: string; created_at: string }[]
): HistoricalConsultation[] {
  const ordered = [...events].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
  const activeCheckIns = new Map<string, number>();
  const results: HistoricalConsultation[] = [];

  for (const ev of ordered) {
    const key = `${ev.location_id}:${ev.user_id}`;
    const ts = new Date(ev.created_at).getTime();
    if (!Number.isFinite(ts)) continue;

    if (ev.event_type === 'check_in') {
      activeCheckIns.set(key, ts);
    } else if (ev.event_type === 'check_out') {
      const startTs = activeCheckIns.get(key);
      activeCheckIns.delete(key);
      if (startTs) {
        const mins = (ts - startTs) / 60000;
        if (mins >= 2 && mins <= 90) {
          const d = new Date(startTs);
          results.push({
            doctorId: DOCTORS[0].id,
            visitType: 'routine',
            hour: d.getHours(),
            dayOfWeek: d.getDay(),
            queueDepth: 2,
            durationMinutes: Number(mins.toFixed(2)),
            timestamp: startTs,
          });
        }
      }
    } else if (ev.event_type === 'cancel') {
      activeCheckIns.delete(key);
    }
  }

  return results;
}
