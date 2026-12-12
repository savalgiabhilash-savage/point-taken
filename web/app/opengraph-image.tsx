import { ImageResponse } from "next/og";

// The social card shown when pointtakenfpl.com (or any page without its own) is shared: Matchday navy, the
// cyan→blue brand, the promise and the three core jobs. Generated at build time.
export const alt = "Point Taken: FPL projections, transfer planner and chip timing";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  const dot = (x: number, y: number, label: string, cap = false) => (
    <div
      style={{
        position: "absolute", left: x, top: y, display: "flex", alignItems: "center", gap: 6, padding: "6px 14px",
        borderRadius: 999, background: "rgba(10,16,36,.9)", border: `2px solid ${cap ? "#22d3ee" : "rgba(34,211,238,.45)"}`,
        color: "#eef2ff", fontSize: 22, fontWeight: 700,
      }}
    >
      {cap ? <div style={{ display: "flex", width: 24, height: 24, borderRadius: 999, background: "#22d3ee", color: "#06132a", fontSize: 15, alignItems: "center", justifyContent: "center" }}>C</div> : null}
      {label}
    </div>
  );
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "radial-gradient(circle at 78% 40%, #12305a 0%, #0a1024 60%)", color: "#eef2ff", fontFamily: "sans-serif", position: "relative" }}>
        <div style={{ display: "flex", flexDirection: "column", padding: "64px 0 0 72px", width: 700 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 34, fontWeight: 800 }}>
            <div style={{ display: "flex", width: 52, height: 52, borderRadius: 10, background: "linear-gradient(120deg,#22d3ee,#3b82f6)", color: "#0a1024", alignItems: "center", justifyContent: "center", fontSize: 32, fontWeight: 900 }}>P</div>
            <span style={{ color: "#22d3ee" }}>Point Taken</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 56, fontSize: 76, fontWeight: 900, lineHeight: 1.02, letterSpacing: -1 }}>
            <span>Your FPL team,</span>
            <span style={{ color: "#22d3ee" }}>planned to the point.</span>
          </div>
          <div style={{ display: "flex", marginTop: 30, fontSize: 28, color: "#94a3c7", lineHeight: 1.35 }}>
            Projected points for every player, a multi-week transfer plan, captain picks and chip timing.
          </div>
          <div style={{ display: "flex", marginTop: 34, fontSize: 24, color: "#22d3ee", fontWeight: 700 }}>pointtakenfpl.com · free to start</div>
        </div>
        {/* A small formation, echoing the landing hero. */}
        <div style={{ position: "absolute", right: 40, top: 70, width: 420, height: 490, display: "flex", borderRadius: 24, border: "2px solid rgba(34,211,238,.35)", background: "rgba(17,26,51,.6)" }}>
          <div style={{ position: "absolute", left: 0, right: 0, top: 245, height: 2, background: "rgba(34,211,238,.3)" }} />
          <div style={{ position: "absolute", left: 160, top: 195, width: 100, height: 100, borderRadius: 999, border: "2px solid rgba(34,211,238,.3)" }} />
          {dot(55, 40, "5.3")}{dot(165, 30, "6.8", true)}{dot(300, 40, "4.7")}
          {dot(20, 150, "5.2")}{dot(120, 170, "6.1")}{dot(225, 170, "5.7")}{dot(330, 150, "4.9")}
          {dot(60, 310, "4.6")}{dot(180, 320, "5.0")}{dot(300, 310, "4.3")}
          {dot(180, 420, "4.1")}
        </div>
      </div>
    ),
    size,
  );
}
