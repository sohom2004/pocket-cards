import QRCode from "qrcode";

const DARK = "#0b0b0d";

export interface QrOptions {
  format: "svg" | "png";
  /** PNG width in px (64..2048). */
  size?: number;
  transparent?: boolean;
}

export function parseQrOptions(url: URL): QrOptions {
  const format = url.searchParams.get("format") === "png" ? "png" : "svg";
  const size = Number(url.searchParams.get("size") ?? 512);
  const transparent = /^(1|true|yes)$/i.test(url.searchParams.get("transparent") ?? "");
  return { format, size: Number.isFinite(size) ? Math.min(2048, Math.max(64, Math.round(size))) : 512, transparent };
}

/** Render a QR code image response for `text`. */
export async function qrResponse(text: string, opts: QrOptions, filename = "qr"): Promise<Response> {
  const color = { dark: DARK, light: opts.transparent ? "#0000" : "#ffffff" };
  const headers: Record<string, string> = { "cache-control": "public, max-age=3600" };
  if (opts.format === "png") {
    const buf = await QRCode.toBuffer(text, { type: "png", margin: 1, width: opts.size ?? 512, color, errorCorrectionLevel: "M" });
    return new Response(new Uint8Array(buf), {
      headers: { ...headers, "content-type": "image/png", "content-disposition": `inline; filename="${filename}.png"` },
    });
  }
  const svg = await QRCode.toString(text, { type: "svg", margin: 1, color, errorCorrectionLevel: "M" });
  return new Response(svg, {
    headers: { ...headers, "content-type": "image/svg+xml; charset=utf-8", "content-disposition": `inline; filename="${filename}.svg"` },
  });
}
