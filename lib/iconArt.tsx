/** The app icon: a black rounded square with an italic serif x² — rendered by next/og. */
export function IconArt({ size, maskable = false }: { size: number; maskable?: boolean }) {
  const pad = maskable ? size * 0.1 : 0;
  return (
    <div style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center", background: maskable ? "#151515" : "transparent" }}>
      <div
        style={{
          width: size - pad * 2,
          height: size - pad * 2,
          borderRadius: maskable ? 0 : size * 0.22,
          background: "#151515",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#f5f5f2",
          fontFamily: "serif",
          fontStyle: "italic",
          fontSize: size * 0.5,
          paddingBottom: size * 0.04,
        }}
      >
        x<span style={{ fontSize: size * 0.27, marginTop: -size * 0.22, marginLeft: size * 0.02, fontStyle: "normal" }}>2</span>
      </div>
    </div>
  );
}
