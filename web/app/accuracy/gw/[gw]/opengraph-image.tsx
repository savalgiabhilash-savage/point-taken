import { ImageResponse } from "next/og";
import { loadGwReview } from "@/lib/gw-review";

// Share image for a gameweek review: Best XI predicted vs actual, captain, best hit.
export const alt = "FPL gameweek review on Point Taken";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ gw: string }> }) {
  const { gw } = await params;
  let r: Awaited<ReturnType<typeof loadGwReview>> = null;
  try { r = await loadGwReview(Number(gw)); } catch {}
  const box = (label: string, value: string, accent = false) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1, padding: "22px 10px", borderRadius: 20, border: "2px solid #22d3ee55", background: "#0f1a3a" }}>
      <div style={{ display: "flex", fontSize: 26, color: "#94a3c7" }}>{label}</div>
      <div style={{ display: "flex", fontSize: 92, fontWeight: 900, color: accent ? "#22d3ee" : "#eef2ff" }}>{value}</div>
    </div>
  );
  const hit = r?.hits[0];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "56px 72px", background: "radial-gradient(circle at 30% 30%, #12305a 0%, #0a1024 70%)", color: "#eef2ff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", fontSize: 28, color: "#22d3ee", fontWeight: 700 }}>WE SAID / IT HAPPENED</div>
        <div style={{ display: "flex", fontSize: 76, fontWeight: 900, marginTop: 6 }}>{`FPL Gameweek ${gw}`}</div>
        <div style={{ display: "flex", gap: 24, marginTop: 30 }}>
          {box("Best XI: we said", r?.xi ? r.xi.predicted.toFixed(0) : "—")}
          {box("It scored", r?.xi ? r.xi.actual.toFixed(0) : "—", true)}
          {box(`Captain ${r?.captain?.name ?? ""}`.slice(0, 24), r?.captain ? String(r.captain.actual * 2) : "—")}
        </div>
        <div style={{ display: "flex", fontSize: 28, color: "#94a3c7", marginTop: 30 }}>
          {hit ? `Best hit: ${hit.name}, ${hit.predicted.toFixed(1)} projected → ${hit.actual} pts` : ""}
        </div>
        <div style={{ display: "flex", fontSize: 26, color: "#94a3c7", marginTop: 10 }}>Every prediction checked against real points · pointtakenfpl.com</div>
      </div>
    ),
    size,
  );
}
