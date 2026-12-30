/**
 * Générateur PDF minimal sans dépendance externe.
 * Produit des documents A4 simples (titre, lignes, tableaux) avec polices
 * standard Helvetica encodées WinAnsi (accents français corrects).
 * Le QR d'authenticité est dessiné en rectangles vectoriels (aucune image
 * bitmap embarquée) — il reste net à l'impression et lisible au téléphone.
 */
import { create as qrCreate, type QRCode } from "qrcode";

export type PdfLine =
  | { type: "title"; text: string }
  | { type: "subtitle"; text: string }
  | { type: "text"; text: string; bold?: boolean; size?: number; color?: [number, number, number] }
  | { type: "kv"; label: string; value: string }
  | { type: "table"; headers: string[]; widths: number[]; rows: string[][]; rowColors?: ([number, number, number] | null)[] }
  | { type: "qr"; text: string; label?: string }
  | { type: "rule" }
  | { type: "space"; h?: number };

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 50;

/** Convertit et échappe une chaîne pour une chaîne littérale PDF WinAnsi. */
function pdfEscape(text: string): string {
  return text
    .replace(/\u2019/g, "'")
    .replace(/\u2018/g, "'")
    .replace(/\u2013|\u2014/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00a0/g, " ")
    .replace(/[€]/g, "F")
    .replace(/[^\x00-\xFF]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function truncateForWidth(text: string, maxWidth: number, fontSize: number): string {
  // Largeur moyenne approximative Helvetica ≈ 0.5 × taille
  const maxChars = Math.floor(maxWidth / (fontSize * 0.5));
  if (text.length <= maxChars) return text;
  return text.slice(0, Math.max(0, maxChars - 1)) + "…".replace("…", ".");
}

class PdfBuilder {
  private pages: string[] = [];
  private current: string[] = [];
  private y = PAGE_H - MARGIN;

  private newPage() {
    if (this.current.length > 0) this.pages.push(this.current.join("\n"));
    this.current = [];
    this.y = PAGE_H - MARGIN;
  }

  private ensureSpace(h: number) {
    if (this.y - h < MARGIN + 30) this.newPage();
  }

  private setFont(name: "F1" | "F2", size: number, color?: [number, number, number]) {
    const c = color ?? [0, 0, 0];
    this.current.push(
      `BT /${name} ${size} Tf ${c[0]} ${c[1]} ${c[2]} rg`
    );
  }

  private drawText(x: number, text: string) {
    this.current.push(`1 0 0 1 ${x.toFixed(2)} ${this.y.toFixed(2)} Tm (${pdfEscape(text)}) Tj ET`);
  }

  title(text: string) {
    this.ensureSpace(30);
    this.setFont("F2", 18, [0.024, 0.31, 0.23]); // emerald-950
    this.drawText(MARGIN, text);
    this.current = this.current.slice(0, -2);
    this.current.push(
      `BT /F2 18 Tf 0.024 0.31 0.23 rg 1 0 0 1 ${MARGIN} ${this.y.toFixed(2)} Tm (${pdfEscape(text)}) Tj ET`
    );
    this.y -= 26;
  }

  subtitle(text: string) {
    this.ensureSpace(20);
    this.current.push(`BT /F1 11 Tf 0.42 0.42 0.42 rg 1 0 0 1 ${MARGIN} ${this.y.toFixed(2)} Tm (${pdfEscape(text)}) Tj ET`);
    this.y -= 18;
  }

  text(text: string, bold = false, size = 10.5, color?: [number, number, number]) {
    const lines = text.split("\n");
    for (const line of lines) {
      this.ensureSpace(size + 6);
      const font = bold ? "F2" : "F1";
      const c = color ?? [0.1, 0.1, 0.1];
      this.current.push(
        `BT /${font} ${size} Tf ${c[0]} ${c[1]} ${c[2]} rg 1 0 0 1 ${MARGIN} ${this.y.toFixed(2)} Tm (${pdfEscape(line)}) Tj ET`
      );
      this.y -= size + 5;
    }
  }

  kv(label: string, value: string) {
    this.ensureSpace(18);
    const wrap = (t: string, max: number) => {
      const maxChars = Math.floor(max / 5.5);
      return t.length > maxChars ? t.slice(0, maxChars - 1) + "." : t;
    };
    this.current.push(
      `BT /F1 10.5 Tf 0.42 0.42 0.42 rg 1 0 0 1 ${MARGIN} ${this.y.toFixed(2)} Tm (${pdfEscape(wrap(label, 200))}) Tj ET` +
        `\nBT /F2 10.5 Tf 0.1 0.1 0.1 rg 1 0 0 1 ${(MARGIN + 220).toFixed(2)} ${this.y.toFixed(2)} Tm (${pdfEscape(wrap(value, 260))}) Tj ET`
    );
    this.y -= 16;
  }

  rule() {
    this.ensureSpace(14);
    this.current.push(`0.8 0.8 0.8 RG 0.8 w ${MARGIN} ${(this.y).toFixed(2)} m ${(PAGE_W - MARGIN).toFixed(2)} ${(this.y).toFixed(2)} l S`);
    this.y -= 14;
  }

  space(h = 10) {
    this.y -= h;
  }

  table(headers: string[], widths: number[], rows: string[][], fontSize = 9.5, rowColors?: ([number, number, number] | null)[]) {
    const totalW = widths.reduce((a, b) => a + b, 0);
    const scale = (PAGE_W - 2 * MARGIN) / totalW;
    const ws = widths.map((w) => w * scale);
    const rowH = fontSize + 8;

    // En-tête
    this.ensureSpace(rowH * 2);
    this.current.push(
      `0.93 0.97 0.94 rg ${MARGIN} ${(this.y - rowH + 4).toFixed(2)} ${(PAGE_W - 2 * MARGIN).toFixed(2)} ${rowH} re f`
    );
    let x = MARGIN + 4;
    headers.forEach((h, i) => {
      const w = ws[i] ?? 100;
      this.current.push(
        `BT /F2 ${fontSize} Tf 0.1 0.1 0.1 rg 1 0 0 1 ${x.toFixed(2)} ${(this.y - 2).toFixed(2)} Tm (${pdfEscape(truncateForWidth(h, w - 8, fontSize))}) Tj ET`
      );
      x += w;
    });
    this.y -= rowH + 4;

    rows.forEach((row, r) => {
      this.ensureSpace(rowH);
      const color = rowColors?.[r] ?? null;
      if (color) {
        // Fond rouge pâle pour la ligne entière (ex. élèves absents)
        this.current.push(
          `1 0.94 0.94 rg ${MARGIN} ${(this.y - rowH + 4).toFixed(2)} ${(PAGE_W - 2 * MARGIN).toFixed(2)} ${rowH} re f`
        );
      } else if (r % 2 === 1) {
        this.current.push(
          `0.97 0.97 0.97 rg ${MARGIN} ${(this.y - rowH + 4).toFixed(2)} ${(PAGE_W - 2 * MARGIN).toFixed(2)} ${rowH} re f`
        );
      }
      let cx = MARGIN + 4;
      row.forEach((cell, i) => {
        const w = ws[i] ?? 100;
        const c = color ?? [0.15, 0.15, 0.15];
        this.current.push(
          `BT /${color ? "F2" : "F1"} ${fontSize} Tf ${c[0]} ${c[1]} ${c[2]} rg 1 0 0 1 ${cx.toFixed(2)} ${(this.y - 2).toFixed(2)} Tm (${pdfEscape(truncateForWidth(cell, w - 8, fontSize))}) Tj ET`
        );
        cx += w;
      });
      this.y -= rowH;
    });
    this.y -= 6;
  }

  footer(text: string) {
    this.current.push(
      `BT /F1 8 Tf 0.55 0.55 0.55 rg 1 0 0 1 ${MARGIN} ${(MARGIN - 10).toFixed(2)} Tm (${pdfEscape(text)}) Tj ET`
    );
  }

  /** QR code dessiné en rectangles (vectoriel) + légende centrée. */
  qr(text: string, label?: string) {
    let qr: QRCode;
    try {
      qr = qrCreate(text, { errorCorrectionLevel: "M" });
    } catch {
      return;
    }
    const count = qr.modules.size;
    const data = qr.modules.data;
    const quiet = 2; // modules de silence (bordure blanche)
    const total = count + quiet * 2;
    const qrSize = Math.min(116, PAGE_W - 2 * MARGIN);
    const cell = qrSize / total;
    const x0 = (PAGE_W - qrSize) / 2;
    this.ensureSpace(qrSize + 36);
    const yTop = this.y - qrSize;

    // Cadre blanc + bordure fine
    this.current.push(`1 1 1 rg ${x0.toFixed(2)} ${yTop.toFixed(2)} ${qrSize.toFixed(2)} ${qrSize.toFixed(2)} re f`);
    this.current.push(`0.8 0.8 0.8 RG 0.6 w ${x0.toFixed(2)} ${yTop.toFixed(2)} ${qrSize.toFixed(2)} ${qrSize.toFixed(2)} re S`);
    this.current.push(`0 0 0 rg`);
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (data[r * count + c]) {
          const x = x0 + (c + quiet) * cell;
          const y = yTop + qrSize - (r + 1 + quiet) * cell;
          this.current.push(`${x.toFixed(2)} ${y.toFixed(2)} ${cell.toFixed(3)} ${cell.toFixed(3)} re f`);
        }
      }
    }
    this.y = yTop - 12;

    if (label) {
      this.ensureSpace(16);
      const size = 8.5;
      const wrapped = truncateForWidth(label, PAGE_W - 2 * MARGIN, size);
      const width = wrapped.length * size * 0.5;
      const x = Math.max(MARGIN, (PAGE_W - width) / 2);
      this.current.push(
        `BT /F1 ${size} Tf 0.42 0.42 0.42 rg 1 0 0 1 ${x.toFixed(2)} ${this.y.toFixed(2)} Tm (${pdfEscape(wrapped)}) Tj ET`
      );
      this.y -= size + 5;
    }
  }

  build(): Buffer {
    if (this.current.length > 0) this.pages.push(this.current.join("\n"));
    this.current = [];

    // Assemblage des objets PDF
    const objects: string[] = [];
    const pageCount = this.pages.length;

    // 1: Catalog, 2: Pages, 3: F1, 4: F2, puis pages + contenus
    objects.push("<< /Type /Catalog /Pages 2 0 R >>");
    objects.push(
      `<< /Type /Pages /Kids [${this.pages
        .map((_, i) => `${5 + i * 2} 0 R`)
        .join(" ")}] /Count ${pageCount} >>`
    );
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

    this.pages.forEach((content, i) => {
      const pageId = 5 + i * 2;
      const contentId = pageId + 1;
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`
      );
      objects.push(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
    });

    let out = "%PDF-1.4\n";
    const offsets: number[] = [];
    objects.forEach((obj, i) => {
      offsets.push(Buffer.byteLength(out, "latin1"));
      out += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    });
    const xrefStart = Buffer.byteLength(out, "latin1");
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    offsets.forEach((offset) => {
      out += `${String(offset).padStart(10, "0")} 00000 n \n`;
    });
    out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
    return Buffer.from(out, "latin1");
  }
}

/** Construit un PDF à partir d'une liste de lignes typées. */
export function buildPdf(content: PdfLine[], footer?: string): Buffer {
  const b = new PdfBuilder();
  for (const line of content) {
    switch (line.type) {
      case "title":
        b.title(line.text);
        break;
      case "subtitle":
        b.subtitle(line.text);
        break;
      case "text":
        b.text(line.text, line.bold, line.size, line.color);
        break;
      case "kv":
        b.kv(line.label, line.value);
        break;
      case "table":
        b.table(line.headers, line.widths, line.rows, 9.5, line.rowColors);
        break;
      case "qr":
        b.qr(line.text, line.label);
        break;
      case "rule":
        b.rule();
        break;
      case "space":
        b.space(line.h);
        break;
    }
  }
  if (footer) b.footer(footer);
  return b.build();
}

/** Formate un montant FCFA. */
export function formatFcfa(amount: number): string {
  return `${amount.toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ")} FCFA`;
}
