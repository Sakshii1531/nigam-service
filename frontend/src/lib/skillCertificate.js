import defaultLogo from '../assets/nigam-care.png';

// Draws the certificate once and uses the same picture on screen, in the PDF
// and when sharing. The details come from the server after approval.

const W = 1600, H = 1130;

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  // Without this, a logo from another site would block saving the picture.
  img.crossOrigin = 'anonymous';
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});

/** Shrinks the text until it fits, so a long name is never cut off. */
function fitText(ctx, text, y, { size, weight = 'bold', color, max = 1240, font = 'Arial, sans-serif' }) {
  let px = size;
  do { ctx.font = `${weight} ${px}px ${font}`; px -= 2; } while (ctx.measureText(text).width > max && px > 18);
  ctx.fillStyle = color;
  ctx.fillText(text, W / 2, y);
}

export async function drawCertificate(cert, logoUrl) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  ctx.lineWidth = 16; ctx.strokeStyle = '#0A2F73'; ctx.strokeRect(24, 24, W - 48, H - 48);
  ctx.lineWidth = 5; ctx.strokeStyle = '#F2B90C'; ctx.strokeRect(48, 48, W - 96, H - 96);

  const logo = await loadImage(logoUrl || defaultLogo).catch(() => loadImage(defaultLogo));
  const box = 200, scale = Math.min(box / logo.width, box / logo.height);
  ctx.drawImage(logo, (W - logo.width * scale) / 2, 62 + (box - logo.height * scale) / 2, logo.width * scale, logo.height * scale);

  ctx.textAlign = 'center';
  fitText(ctx, 'NIGAM CARE COMPANY', 298, { size: 34, color: '#0A2F73' });
  fitText(ctx, 'Certificate of Skill', 380, { size: 66, color: '#0A2F73', font: 'Georgia, serif' });
  fitText(ctx, 'This certificate is awarded to', 446, { size: 28, weight: 'normal', color: '#475569' });
  fitText(ctx, cert.partnerName, 532, { size: 68, color: '#0F172A', font: 'Georgia, serif' });
  fitText(ctx, `Partner ID: ${cert.partnerCode || '-'}`, 586, { size: 28, weight: 'normal', color: '#475569' });
  ctx.fillStyle = '#F2B90C'; ctx.fillRect(W / 2 - 130, 614, 260, 5);
  fitText(ctx, 'for passing the NCC skill assessment in', 674, { size: 28, weight: 'normal', color: '#475569' });
  fitText(ctx, cert.skill, 748, { size: 58, color: '#0A2F73' });
  fitText(ctx, cert.title, 806, { size: 30, weight: 'normal', color: '#334155' });

  const issued = new Date(cert.issuedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  [['Assessment score', `${cert.score} / ${cert.totalMarks} (${cert.percentage}%)`], ['Certificate ID', cert.id], ['Issue date', issued]].forEach(([label, value], i) => {
    const x = 100 + i * 475;
    ctx.fillStyle = '#EAF1FC'; ctx.fillRect(x, 864, 450, 116);
    ctx.font = 'normal 24px Arial, sans-serif'; ctx.fillStyle = '#475569'; ctx.fillText(label, x + 225, 904);
    ctx.font = 'bold 28px Arial, sans-serif'; ctx.fillStyle = '#0A2F73'; ctx.fillText(value, x + 225, 950, 430);
  });
  fitText(ctx, 'One Network. One Standard. One Trusted Service Experience.', 1038, { size: 24, weight: 'normal', color: '#64748B' });
  return canvas;
}

const toBlob = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the file'))), type, quality));
export const certificateImage = (canvas) => toBlob(canvas, 'image/png');

/** A one-page A4 landscape PDF holding the certificate picture. */
export async function certificatePdf(canvas) {
  const jpeg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.95)).arrayBuffer());
  const pageW = 842, pageH = 595, scale = Math.min((pageW - 20) / W, (pageH - 20) / H), w = W * scale, h = H * scale;
  const draw = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((pageW - w) / 2).toFixed(2)} ${((pageH - h) / 2).toFixed(2)} cm /Im0 Do Q`;
  const enc = new TextEncoder(), parts = [], offsets = [];
  let length = 0;
  const add = (data) => { const bytes = typeof data === 'string' ? enc.encode(data) : data; parts.push(bytes); length += bytes.length; };
  const object = (n, ...body) => { offsets[n] = length; add(`${n} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  object(4, `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream');
  object(5, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  const xref = length;
  add(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
