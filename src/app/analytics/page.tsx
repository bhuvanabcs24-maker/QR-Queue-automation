'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, ArrowLeft, BarChart3, Clock, ShieldCheck, Stethoscope, TrendingDown } from 'lucide-react';
import {
  DOCTORS,
  ModelBenchmarkMetrics,
  VISIT_TYPES,
  VisitType,
  getWaitModelBenchmark,
  predictQueueWait,
} from '@/lib/waitTimeModel';

export default function ModelAnalyticsPage() {
  const [benchmark, setBenchmark] = useState<ModelBenchmarkMetrics>(() => getWaitModelBenchmark());
  const [peopleAhead, setPeopleAhead] = useState(3);
  const [doctorId, setDoctorId] = useState(DOCTORS[0].id);
  const [visitType, setVisitType] = useState<VisitType>('routine');
  const [hour, setHour] = useState(() => new Date().getHours());
  const [dayOfWeek, setDayOfWeek] = useState(() => new Date().getDay());

  useEffect(() => {
    fetch('/api/wait-prediction?ahead=3', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.benchmark) setBenchmark(data.benchmark);
      })
      .catch(() => {});
  }, []);

  const simDate = new Date();
  const dayDiff = dayOfWeek - simDate.getDay();
  simDate.setDate(simDate.getDate() + dayDiff);
  simDate.setHours(hour, 15, 0, 0);

  const prediction = predictQueueWait({
    peopleAhead,
    doctorId,
    visitType,
    timestamp: simDate,
  });

  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  return (
    <div className="app-content" style={{ maxWidth: '920px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <Link href="/" className="btn btn-secondary" style={{ width: 'auto', padding: '8px 14px', fontSize: '0.85rem' }}>
          <ArrowLeft size={16} /> Back to Clinics
        </Link>
        <span className="badge badge-success">Ridge ML Model · Live Holdout Evaluation</span>
      </div>

      <div>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.03em' }}>
          ML Wait-Time Prediction &amp; Baseline Accuracy
        </h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginTop: '6px' }}>
          Trained on {benchmark.sampleCount} historical consultations ({benchmark.trainCount} train / {benchmark.testCount} held-out test) using doctor, time of day, day of week, visit type, and queue depth.
        </p>
      </div>

      {/* Accuracy Benchmark Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
        <div className="card glass" style={{ gap: '6px' }}>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <TrendingDown size={15} color="#07685f" /> Error Reduction vs. Naive
          </span>
          <strong style={{ fontSize: '2rem', color: 'var(--accent)', lineHeight: 1.1 }}>
            {benchmark.maeImprovementPct}%
          </strong>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            Lower MAE than people × avg time
          </span>
        </div>

        <div className="card glass" style={{ gap: '6px' }}>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <BarChart3 size={15} color="#07685f" /> ML vs. Naive MAE
          </span>
          <strong style={{ fontSize: '2rem', color: 'var(--text-primary)', lineHeight: 1.1 }}>
            {benchmark.ml.maeMinutes}m <span style={{ fontSize: '1rem', color: 'var(--text-muted)', fontWeight: 500 }}>vs {benchmark.naive.maeMinutes}m</span>
          </strong>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            RMSE: {benchmark.ml.rmseMinutes}m vs {benchmark.naive.rmseMinutes}m naive
          </span>
        </div>

        <div className="card glass" style={{ gap: '6px' }}>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ShieldCheck size={15} color="#07685f" /> Within ±5 min Accuracy
          </span>
          <strong style={{ fontSize: '2rem', color: 'var(--accent)', lineHeight: 1.1 }}>
            {benchmark.ml.withinFiveMinPct}%
          </strong>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            Naive baseline: {benchmark.naive.withinFiveMinPct}%
          </span>
        </div>

        <div className="card glass" style={{ gap: '6px' }}>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Activity size={15} color="#07685f" /> Range Coverage
          </span>
          <strong style={{ fontSize: '2rem', color: 'var(--text-primary)', lineHeight: 1.1 }}>
            {benchmark.intervalCoveragePct}%
          </strong>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            Held-out actuals inside predicted range
          </span>
        </div>
      </div>

      {/* Interactive Prediction Simulator */}
      <div className="card glass" style={{ gap: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 750, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock size={18} color="#07685f" /> Interactive Wait-Time Simulator
          </h2>
          <span className="badge badge-success">Predicted Range: {prediction.rangeLabel}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
          <label className="form-group">
            <span className="form-label">People Ahead ({peopleAhead})</span>
            <input
              type="range"
              min={0}
              max={10}
              value={peopleAhead}
              onChange={(e) => setPeopleAhead(Number(e.target.value))}
            />
          </label>

          <label className="form-group">
            <span className="form-label">Doctor</span>
            <select className="input-field" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
              {DOCTORS.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>

          <label className="form-group">
            <span className="form-label">Visit Type</span>
            <select className="input-field" value={visitType} onChange={(e) => setVisitType(e.target.value as VisitType)}>
              {VISIT_TYPES.map((v) => (
                <option key={v.type} value={v.type}>{v.label}</option>
              ))}
            </select>
          </label>

          <label className="form-group">
            <span className="form-label">Time of Day</span>
            <select className="input-field" value={hour} onChange={(e) => setHour(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, idx) => idx + 8).map((h) => (
                <option key={h} value={h}>{h}:00</option>
              ))}
            </select>
          </label>

          <label className="form-group">
            <span className="form-label">Day of Week</span>
            <select className="input-field" value={dayOfWeek} onChange={(e) => setDayOfWeek(Number(e.target.value))}>
              {days.map((d, idx) => (
                <option key={d} value={idx}>{d}</option>
              ))}
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', padding: '14px', background: '#f0f5f3', borderRadius: '12px', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>ML Expected Wait ({prediction.confidencePercent}% confidence range)</div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--accent)' }}>
              {prediction.rangeLabel} <span style={{ fontSize: '0.9rem', fontWeight: 500, color: 'var(--text-secondary)' }}>(point estimate: {prediction.expectedMinutes} min · {prediction.perPatientMinutes} min/pt)</span>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Naive baseline (people × avg)</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{prediction.naiveMinutes} min</div>
          </div>
        </div>
      </div>

      {/* Feature Breakdown Tables */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
        <div className="card glass" style={{ gap: '10px' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 750, display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Stethoscope size={16} color="#07685f" /> Duration by Doctor
          </h3>
          {benchmark.featureSummary.doctors.map((d) => (
            <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
              <span>{d.name} <small style={{ color: 'var(--text-muted)' }}>({d.specialty})</small></span>
              <strong>{d.avgMinutes} min</strong>
            </div>
          ))}
        </div>

        <div className="card glass" style={{ gap: '10px' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 750 }}>Duration by Visit Type</h3>
          {benchmark.featureSummary.visitTypes.map((v) => (
            <div key={v.type} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
              <span>{v.label}</span>
              <strong>{v.avgMinutes} min</strong>
            </div>
          ))}
        </div>

        <div className="card glass" style={{ gap: '10px' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 750 }}>Time of Day &amp; Day of Week</h3>
          {benchmark.featureSummary.timeWindows.map((t) => (
            <div key={t.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
              <span>{t.label}</span>
              <strong>{t.avgMinutes} min</strong>
            </div>
          ))}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px', marginTop: '4px', fontSize: '0.8rem' }}>
            {benchmark.featureSummary.days.map((d) => (
              <div key={d.label} style={{ display: 'flex', justifyContent: 'space-between', background: '#f4f7f6', padding: '5px 8px', borderRadius: '6px' }}>
                <span>{d.label.slice(0, 3)}</span>
                <strong>{d.avgMinutes}m</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
