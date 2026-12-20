import { ImageResponse } from "next/og";
import { IconArt } from "@/lib/iconArt";

const SIZES = new Set([192, 512]);

export async function GET(_: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size: raw } = await params;
  const maskable = raw.endsWith("-maskable");
  const size = Number(raw.replace("-maskable", "").replace(".png", ""));
  if (!SIZES.has(size)) return new Response("not found", { status: 404 });
  return new ImageResponse(<IconArt size={size} maskable={maskable} />, { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } });
}
