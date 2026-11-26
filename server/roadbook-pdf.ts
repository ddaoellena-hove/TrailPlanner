import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { type Roadbook, sanitizePdfText } from '../shared/roadbook';

const PAGE_W = 595.28; // A4 portrait
const PAGE_H = 841.89;
const MARGIN = 44;
const CONTENT_W = PAGE_W - MARGIN * 2;
const FOOTER_H = 30;

const COLOR_ACCENT = rgb(0.18, 0.42, 0.3);
const COLOR_TEXT = rgb(0.14, 0.16, 0.15);
const COLOR_MUTED = rgb(0.42, 0.45, 0.43);
const COLOR_BORDER = rgb(0.84, 0.86, 0.84);
const COLOR_BG_SOFT = rgb(0.95, 0.96, 0.95);
const COLOR_WARN = rgb(0.72, 0.25, 0.15);

const DAY_RGB = [
  rgb(0.84, 0.37, 0.0),
  rgb(0.0, 0.45, 0.7),
  rgb(0.0, 0.62, 0.45),
  rgb(0.8, 0.47, 0.65),
  rgb(0.48, 0.2, 0.58),
  rgb(0.7, 0.09, 0.17),
];

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = sanitizePdfText(text);
  if (!safe) return [];
  const words = safe.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      current = word;
    } else {
      // Coupe un mot plus large que la colonne pour éviter tout débordement.
      let chunk = '';
      for (const ch of word) {
        if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
    }
  }
  if (current) lines.push(current);
  return lines;
}

class PdfCursor {
  readonly doc: PDFDocument;
  readonly regular: PDFFont;
  readonly bold: PDFFont;
  readonly italic: PDFFont;
  page: PDFPage;
  y: number;

  constructor(doc: PDFDocument, regular: PDFFont, bold: PDFFont, italic: PDFFont) {
    this.doc = doc;
    this.regular = regular;
    this.bold = bold;
    this.italic = italic;
    this.page = doc.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - MARGIN;
  }

  ensureSpace(needed: number): void {
    if (this.y - needed < MARGIN + FOOTER_H) {
      this.page = this.doc.addPage([PAGE_W, PAGE_H]);
      this.y = PAGE_H - MARGIN;
    }
  }

  drawTextLines(
    text: string,
    opts: {
      x?: number;
      maxWidth?: number;
      size?: number;
      lineHeight?: number;
      font?: PDFFont;
      color?: ReturnType<typeof rgb>;
    } = {},
  ): void {
    const x = opts.x ?? MARGIN;
    const size = opts.size ?? 9.5;
    const lineHeight = opts.lineHeight ?? size * 1.38;
    const font = opts.font ?? this.regular;
    const color = opts.color ?? COLOR_TEXT;
    const maxWidth = opts.maxWidth ?? PAGE_W - MARGIN - x;

    for (const rawLine of text.split(/\r?\n/)) {
      const wrapped = wrapText(rawLine, font, size, maxWidth);
      for (const line of wrapped) {
        this.ensureSpace(lineHeight + 2);
        this.page.drawText(line, { x, y: this.y - size, size, font, color });
        this.y -= lineHeight;
      }
    }
  }

  drawSectionTitle(title: string): void {
    this.y -= 6;
    this.ensureSpace(26);
    this.page.drawText(sanitizePdfText(title), {
      x: MARGIN,
      y: this.y - 12,
      size: 12,
      font: this.bold,
      color: COLOR_ACCENT,
    });
    this.y -= 17;
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE_W - MARGIN, y: this.y },
      thickness: 0.75,
      color: COLOR_BORDER,
    });
    this.y -= 8;
  }
}

/** Génère le document PDF A4 d'un roadbook de voyage (SPEC V2). */
export async function renderRoadbookPdf(roadbook: Roadbook): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(sanitizePdfText(`Roadbook — ${roadbook.title}`));
  doc.setCreator('Itinera');

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const c = new PdfCursor(doc, regular, bold, italic);

  // En-tête principal.
  c.page.drawText('ITINERA · ROADBOOK', {
    x: MARGIN,
    y: c.y - 8,
    size: 8,
    font: bold,
    color: COLOR_ACCENT,
  });
  c.y -= 14;
  c.drawTextLines(roadbook.title, { size: 20, lineHeight: 24, font: bold, color: COLOR_TEXT });
  c.drawTextLines(
    [roadbook.dateRange, roadbook.daysSummary, ...(roadbook.routeSummary ? [roadbook.routeSummary] : [])].join(' · '),
    { size: 10, lineHeight: 14, color: COLOR_MUTED },
  );
  if (roadbook.badges.length > 0) {
    c.drawTextLines(roadbook.badges.join(' · '), {
      size: 9,
      lineHeight: 13,
      font: italic,
      color: COLOR_ACCENT,
    });
  }
  c.y -= 6;

  // Bandeau KPIs.
  const kpiItems = [
    { label: 'Rando', value: roadbook.kpis.hikingKm },
    { label: 'Dénivelé', value: roadbook.kpis.elevationGainM },
    { label: 'Marche', value: roadbook.kpis.hikingDuration },
    { label: 'Route', value: `${roadbook.kpis.drivingDuration} (${roadbook.kpis.drivingKm})` },
    ...(roadbook.kpis.budgetTotal ? [{ label: 'Budget', value: roadbook.kpis.budgetTotal }] : []),
  ];
  const boxGap = 6;
  const boxW = (CONTENT_W - boxGap * (kpiItems.length - 1)) / kpiItems.length;
  const boxH = 38;
  c.ensureSpace(boxH + 8);
  const boxTop = c.y;
  kpiItems.forEach((item, idx) => {
    const bx = MARGIN + idx * (boxW + boxGap);
    c.page.drawRectangle({
      x: bx,
      y: boxTop - boxH,
      width: boxW,
      height: boxH,
      color: COLOR_BG_SOFT,
      borderColor: COLOR_BORDER,
      borderWidth: 0.6,
    });
    c.page.drawText(sanitizePdfText(item.label), {
      x: bx + 7,
      y: boxTop - 13,
      size: 7.5,
      font: regular,
      color: COLOR_MUTED,
    });
    c.page.drawText(sanitizePdfText(item.value), {
      x: bx + 7,
      y: boxTop - 28,
      size: 9.5,
      font: bold,
      color: COLOR_TEXT,
    });
  });
  c.y = boxTop - boxH - 12;

  // Tableau synthétique jour par jour.
  if (roadbook.overviewRows.length > 0) {
    c.drawSectionTitle('Vue d’ensemble');
    const cols = [
      { label: 'Jour', x: MARGIN, w: 34 },
      { label: 'Secteur et randos', x: MARGIN + 36, w: 196 },
      { label: 'Marche / D+', x: MARGIN + 236, w: 96 },
      { label: 'Route', x: MARGIN + 336, w: 56 },
      { label: 'Nuit', x: MARGIN + 396, w: CONTENT_W - 396 },
    ];
    c.ensureSpace(20);
    for (const col of cols) {
      c.page.drawText(sanitizePdfText(col.label), {
        x: col.x,
        y: c.y - 8,
        size: 8,
        font: bold,
        color: COLOR_MUTED,
      });
    }
    c.y -= 13;

    for (const row of roadbook.overviewRows) {
      const sectorLines = wrapText(row.sector, regular, 8.5, cols[1]!.w);
      const nightLines = wrapText(row.night, regular, 8.5, cols[4]!.w);
      const lineCount = Math.max(1, sectorLines.length, nightLines.length);
      const rowH = lineCount * 11 + 6;
      c.ensureSpace(rowH);

      const topY = c.y;
      c.page.drawText(sanitizePdfText(row.day), {
        x: cols[0]!.x,
        y: topY - 9,
        size: 8.5,
        font: bold,
        color: COLOR_ACCENT,
      });
      sectorLines.forEach((line, i) => {
        c.page.drawText(line, {
          x: cols[1]!.x,
          y: topY - 9 - i * 11,
          size: 8.5,
          font: regular,
          color: COLOR_TEXT,
        });
      });
      c.page.drawText(sanitizePdfText(row.hiking), {
        x: cols[2]!.x,
        y: topY - 9,
        size: 8.5,
        font: regular,
        color: COLOR_TEXT,
      });
      c.page.drawText(sanitizePdfText(row.driving), {
        x: cols[3]!.x,
        y: topY - 9,
        size: 8.5,
        font: regular,
        color: COLOR_TEXT,
      });
      nightLines.forEach((line, i) => {
        c.page.drawText(line, {
          x: cols[4]!.x,
          y: topY - 9 - i * 11,
          size: 8.5,
          font: regular,
          color: COLOR_TEXT,
        });
      });

      c.y = topY - rowH;
      c.page.drawLine({
        start: { x: MARGIN, y: c.y + 2 },
        end: { x: PAGE_W - MARGIN, y: c.y + 2 },
        thickness: 0.4,
        color: COLOR_BORDER,
      });
    }
    c.y -= 6;
  }

  // Fiches détaillées par jour.
  for (const day of roadbook.days) {
    c.y -= 6;
    c.ensureSpace(58);
    const dayColor = DAY_RGB[(day.index - 1) % DAY_RGB.length]!;
    const badgeLabel = `J${day.index}`;
    const badgeW = 24;
    c.page.drawRectangle({
      x: MARGIN,
      y: c.y - 16,
      width: badgeW,
      height: 16,
      color: dayColor,
    });
    c.page.drawText(badgeLabel, {
      x: MARGIN + 5,
      y: c.y - 12,
      size: 9.5,
      font: bold,
      color: rgb(1, 1, 1),
    });
    const heading = day.title ? `${day.dateLabel} — ${day.title}` : day.dateLabel;
    c.page.drawText(sanitizePdfText(heading), {
      x: MARGIN + badgeW + 8,
      y: c.y - 12,
      size: 11.5,
      font: bold,
      color: COLOR_TEXT,
    });
    c.y -= 21;

    c.drawTextLines(day.totalsLabel, { size: 9, lineHeight: 12.5, font: bold, color: COLOR_MUTED });
    const contextBits = [
      ...(day.sunLabel ? [day.sunLabel] : []),
      ...(day.weatherLabel ? [`Météo : ${day.weatherLabel}`] : []),
    ];
    if (contextBits.length > 0) {
      c.drawTextLines(contextBits.join(' · '), { size: 8.5, lineHeight: 12, color: COLOR_MUTED });
    }
    for (const alert of day.alerts) {
      c.drawTextLines(`! ${alert}`, { size: 8.5, lineHeight: 12, font: bold, color: COLOR_WARN });
    }
    c.y -= 2;

    for (const entry of day.entries) {
      if (entry.kind === 'drive') {
        c.drawTextLines(`[Voiture] ${entry.label} : ${entry.detail}`, {
          x: MARGIN + 8,
          size: 8.5,
          lineHeight: 12,
          color: COLOR_MUTED,
        });
      } else if (entry.kind === 'hike') {
        c.ensureSpace(34);
        const header = entry.timing ? `[Rando] ${entry.name} (${entry.timing})` : `[Rando] ${entry.name}`;
        c.drawTextLines(header, {
          x: MARGIN + 8,
          size: 9.5,
          lineHeight: 13,
          font: bold,
          color: COLOR_TEXT,
        });
        c.drawTextLines(`${entry.stats} · ${entry.meta} · Départ ${entry.coords}`, {
          x: MARGIN + 16,
          size: 8.5,
          lineHeight: 12,
          color: COLOR_MUTED,
        });
        if (entry.notes) {
          c.drawTextLines(entry.notes, {
            x: MARGIN + 16,
            size: 8.5,
            lineHeight: 12,
            font: italic,
            color: COLOR_TEXT,
          });
        }
      } else {
        c.ensureSpace(24);
        c.drawTextLines(`[${entry.typeLabel}] ${entry.name}`, {
          x: MARGIN + 8,
          size: 9,
          lineHeight: 12.5,
          font: bold,
          color: COLOR_TEXT,
        });
        const meta = [...(entry.detail ? [entry.detail] : []), entry.coords].join(' · ');
        c.drawTextLines(meta, { x: MARGIN + 16, size: 8.5, lineHeight: 12, color: COLOR_MUTED });
        if (entry.notes) {
          c.drawTextLines(entry.notes, {
            x: MARGIN + 16,
            size: 8.5,
            lineHeight: 12,
            font: italic,
            color: COLOR_TEXT,
          });
        }
      }
    }

    if (day.night) {
      c.drawTextLines(
        `[Nuit] ${day.night.name}${day.night.detail ? ` — ${day.night.detail}` : ''} (${day.night.coords})`,
        { x: MARGIN + 8, size: 9, lineHeight: 12.5, font: bold, color: COLOR_ACCENT },
      );
      if (day.night.notes) {
        c.drawTextLines(day.night.notes, {
          x: MARGIN + 16,
          size: 8.5,
          lineHeight: 12,
          font: italic,
          color: COLOR_TEXT,
        });
      }
    }
    for (const backup of day.backups) {
      c.drawTextLines(`[Repli] ${backup}`, {
        x: MARGIN + 8,
        size: 8.5,
        lineHeight: 12,
        color: COLOR_MUTED,
      });
    }
    if (day.notes) {
      c.drawTextLines(`Notes : ${day.notes}`, {
        x: MARGIN + 8,
        size: 8.5,
        lineHeight: 12,
        font: italic,
        color: COLOR_TEXT,
      });
    }

    c.y -= 4;
    c.page.drawLine({
      start: { x: MARGIN, y: c.y },
      end: { x: PAGE_W - MARGIN, y: c.y },
      thickness: 0.5,
      color: COLOR_BORDER,
    });
    c.y -= 4;
  }

  // Sections annexes.
  if (roadbook.lodgings.length > 0) {
    c.drawSectionTitle('Hébergements');
    for (const l of roadbook.lodgings) {
      c.drawTextLines(
        `- ${l.name} : ${l.nights} nuit(s) · ${l.price} · ${l.status} · Chiens : ${l.dogs}`,
        { size: 9, lineHeight: 12.5 },
      );
    }
  }

  if (roadbook.checks.length > 0) {
    c.drawSectionTitle('Points à vérifier');
    for (const msg of roadbook.checks) {
      c.drawTextLines(`[ ] ${msg}`, { size: 9, lineHeight: 12.5, color: COLOR_WARN });
    }
  }

  if (roadbook.budget.length > 0) {
    c.drawSectionTitle('Budget');
    for (const row of roadbook.budget) {
      c.drawTextLines(`- ${row.label} : ${row.amount}`, {
        size: 9,
        lineHeight: 12.5,
        font: row.label.startsWith('Total') ? bold : regular,
      });
    }
  }

  if (roadbook.checklist.length > 0) {
    c.drawSectionTitle('Checklist');
    for (const item of roadbook.checklist) {
      c.drawTextLines(`${item.done ? '[x]' : '[ ]'} ${item.label}`, {
        size: 9,
        lineHeight: 12.5,
      });
    }
  }

  // Pied de page numéroté sur chaque page.
  const pages = doc.getPages();
  const totalPages = pages.length;
  const footerLeft = sanitizePdfText(`Itinera · ${roadbook.title} — Généré le ${roadbook.generatedDate}`);
  pages.forEach((p, idx) => {
    const right = `Page ${idx + 1} / ${totalPages}`;
    const rightW = regular.widthOfTextAtSize(right, 8);
    p.drawLine({
      start: { x: MARGIN, y: MARGIN + 14 },
      end: { x: PAGE_W - MARGIN, y: MARGIN + 14 },
      thickness: 0.4,
      color: COLOR_BORDER,
    });
    p.drawText(footerLeft, { x: MARGIN, y: MARGIN + 3, size: 8, font: regular, color: COLOR_MUTED });
    p.drawText(right, {
      x: PAGE_W - MARGIN - rightW,
      y: MARGIN + 3,
      size: 8,
      font: regular,
      color: COLOR_MUTED,
    });
  });

  return doc.save();
}
