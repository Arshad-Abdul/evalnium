export interface ScorecardImagePayload {
  candidateName: string;
  quizTitle: string;
  topic?: string;
  score: number;
  maxScore: number;
  percentage: number;
  correct: number;
  wrong: number;
  skipped: number;
  timeSpentSeconds: number;
  passed: boolean;
  hasCutoff: boolean;
  examSlugOrId: string;
  attemptedAt?: string;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m === 0) return `${rem}s`;
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = String(text || '').trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last).width > maxWidth) {
      lines[maxLines - 1] = last.slice(0, Math.max(10, last.length - 4)) + '…';
    }
  }
  return lines;
}

/**
 * Pure HTML5 Canvas editorial Scorecard PNG generator (1200x630 — WhatsApp, LinkedIn, X, Telegram ready).
 * Zero external library overhead.
 */
export async function generateScorecardPngBlob(data: ScorecardImagePayload): Promise<Blob> {
  const width = 1200;
  const height = 630;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported in this browser.');

  // Outer canvas background
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, width, height);

  // Main white editorial card
  const cx = 44;
  const cy = 36;
  const cw = width - 88;
  const ch = height - 72;

  ctx.save();
  drawRoundedRect(ctx, cx, cy, cw, ch, 18);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();
  ctx.clip();

  // Crisp 8px Evalnium Blue top bar
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(cx, cy, cw, 8);

  // Top Header Row
  const padX = cx + 48;
  const rightEdge = cx + cw - 48;

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 28px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Evalnium', padX, cy + 58);

  ctx.fillStyle = '#64748b';
  ctx.font = '600 15px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('LIS CBT ASSESSMENT SCORECARD', padX + 140, cy + 56);

  const dateLabel = new Date(data.attemptedAt || Date.now()).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 16px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(dateLabel, rightEdge, cy + 56);
  ctx.textAlign = 'left';

  // Divider line
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, cy + 80);
  ctx.lineTo(rightEdge, cy + 80);
  ctx.stroke();

  // Exam Title & Candidate Name
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 32px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const titleLines = wrapLines(ctx, data.quizTitle, cw - 96, 2);
  titleLines.forEach((line, i) => {
    ctx.fillText(line, padX, cy + 132 + i * 40);
  });

  const metaY = cy + 132 + titleLines.length * 40 + 6;
  ctx.fillStyle = '#475569';
  ctx.font = '600 19px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`Candidate: ${data.candidateName || 'LIS Aspirant'}`, padX, metaY);

  if (data.topic) {
    ctx.fillStyle = '#1d4ed8';
    ctx.font = '600 17px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(data.topic.slice(0, 42), rightEdge, metaY);
    ctx.textAlign = 'left';
  }

  // Hero Score Banner Box
  const heroY = metaY + 26;
  const heroH = 148;
  drawRoundedRect(ctx, padX, heroY, cw - 96, heroH, 14);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  // Left: Giant Percentage
  ctx.fillStyle = '#1d4ed8';
  ctx.font = '800 68px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`${data.percentage}%`, padX + 34, heroY + 94);

  ctx.fillStyle = '#64748b';
  ctx.font = '600 16px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('OVERALL SCORE', padX + 36, heroY + 122);

  // Middle: Raw Marks + Accuracy
  const attempted = data.correct + data.wrong;
  const accuracy = attempted > 0 ? Math.round((data.correct / attempted) * 100) : 0;

  ctx.fillStyle = '#0f172a';
  ctx.font = '700 36px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`${data.score} / ${data.maxScore}`, padX + 300, heroY + 76);
  ctx.fillStyle = '#475569';
  ctx.font = '600 17px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`Marks Scored  ·  Accuracy: ${accuracy}%`, padX + 300, heroY + 110);

  // Right: Status Badge
  const statusText = !data.hasCutoff ? 'PRACTICE COMPLETE' : data.passed ? 'QUALIFIED' : 'NEEDS REVISION';
  const statusBg = !data.hasCutoff ? '#eff6ff' : data.passed ? '#ecfdf5' : '#fffbeb';
  const statusBorder = !data.hasCutoff ? '#bfdbfe' : data.passed ? '#a7f3d0' : '#fde68a';
  const statusFg = !data.hasCutoff ? '#1d4ed8' : data.passed ? '#047857' : '#b45309';

  ctx.font = '700 17px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const badgeW = Math.max(170, ctx.measureText(statusText).width + 44);
  const badgeX = rightEdge - 28 - badgeW;
  const badgeY = heroY + 48;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, 50, 999);
  ctx.fillStyle = statusBg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = statusBorder;
  ctx.stroke();

  ctx.fillStyle = statusFg;
  ctx.textAlign = 'center';
  ctx.fillText(statusText, badgeX + badgeW / 2, badgeY + 31);
  ctx.textAlign = 'left';

  // 4-Column Breakdown Strip
  const gridY = heroY + heroH + 22;
  const colW = (cw - 96 - 36) / 4;
  const metrics = [
    { label: 'CORRECT', value: String(data.correct), color: '#047857' },
    { label: 'WRONG', value: String(data.wrong), color: '#be123c' },
    { label: 'SKIPPED', value: String(data.skipped), color: '#475569' },
    { label: 'TIME TAKEN', value: formatDuration(data.timeSpentSeconds), color: '#0f172a' },
  ];

  metrics.forEach((m, i) => {
    const mx = padX + i * (colW + 12);
    drawRoundedRect(ctx, mx, gridY, colW, 74, 10);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#e2e8f0';
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = '700 13px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(m.label, mx + 18, gridY + 26);

    ctx.fillStyle = m.color;
    ctx.font = '800 26px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(m.value, mx + 18, gridY + 58);
  });

  // Footer Bar
  const footY = cy + ch - 56;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(cx, footY, cw, 56);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, footY);
  ctx.lineTo(cx + cw, footY);
  ctx.stroke();

  ctx.fillStyle = '#475569';
  ctx.font = '600 16px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Free NTA-Style Bilingual LIS CBT Mock Tests & Jobs', padX, footY + 34);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#1d4ed8';
  ctx.font = '700 16px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const shortLink = `evalnium.com/exam/${data.examSlugOrId}`.slice(0, 48);
  ctx.fillText(shortLink, rightEdge, footY + 34);
  ctx.textAlign = 'left';

  ctx.restore();

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode Scorecard PNG.'));
    }, 'image/png');
  });
}

export async function downloadScorecardPng(data: ScorecardImagePayload): Promise<void> {
  const blob = await generateScorecardPngBlob(data);
  const url = URL.createObjectURL(blob);
  const safeName = data.quizTitle.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 42);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Evalnium_Scorecard_${safeName}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function shareScorecardPng(data: ScorecardImagePayload): Promise<'shared' | 'downloaded'> {
  const blob = await generateScorecardPngBlob(data);
  const safeName = data.quizTitle.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 42);
  const file = new File([blob], `Evalnium_Scorecard_${safeName}.png`, { type: 'image/png' });
  const examUrl = `https://evalnium.com/exam/${encodeURIComponent(data.examSlugOrId)}`;
  const shareText = `I scored ${data.score}/${data.maxScore} (${data.percentage}%) on "${data.quizTitle}" at Evalnium! Try this free LIS CBT mock test: ${examUrl}`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    await navigator.share({
      title: `Evalnium Scorecard — ${data.quizTitle}`,
      text: shareText,
      files: [file],
    });
    return 'shared';
  }

  // Fallback on desktop: download PNG + copy share text
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Evalnium_Scorecard_${safeName}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  if (navigator.clipboard) {
    navigator.clipboard.writeText(shareText).catch(() => {});
  }
  return 'downloaded';
}
