import { ImageResponse } from "next/og";
import { rateTeam } from "@/lib/rate";

// The share image for a rated team: score, tier, team name and the biggest upgrade.
export const alt = "FPL team rating on Point Taken";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let r: Awaited<ReturnType<typeof rateTeam>> | null = null;
  try { r = await rateTeam(Number(id)); } catch {}
  const score = r?.score ?? 0;
  const up = r?.upgrades[0];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", gap: 64, padding: "0 80px", background: "radial-gradient(circle at 25% 45%, #12305a 0%, #0a1024 65%)", color: "#eef2ff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", width: 340, height: 340, borderRadius: 999, alignItems: "center", justifyContent: "center", flexDirection: "column", border: "18px solid #22d3ee", boxShadow: "0 0 80px #22d3ee55" }}>
          <div style={{ display: "flex", fontSize: 150, fontWeight: 900, lineHeight: 1 }}>{r ? score : "?"}</div>
          <div style={{ display: "flex", fontSize: 28, color: "#94a3c7" }}>out of 100</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ display: "flex", fontSize: 28, color: "#22d3ee", fontWeight: 700 }}>RATE MY FPL TEAM</div>
          <div style={{ display: "flex", fontSize: 64, fontWeight: 900, marginTop: 12, lineHeight: 1.05 }}>{r ? r.teamName.slice(0, 26) : "FPL team"}</div>
          <div style={{ display: "flex", fontSize: 48, fontWeight: 800, color: "#22d3ee", marginTop: 12 }}>{r ? r.tier : ""}</div>
          {up ? <div style={{ display: "flex", fontSize: 28, color: "#94a3c7", marginTop: 28 }}>{`Best move: ${up.out.name} → ${up.in.name} (+${up.gain.toFixed(1)} pts)`}</div> : null}
          <div style={{ display: "flex", fontSize: 26, color: "#94a3c7", marginTop: 36 }}>Rate yours free at pointtakenfpl.com/rate</div>
        </div>
      </div>
    ),
    size,
  );
}
