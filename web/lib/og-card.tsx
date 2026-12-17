import { ImageResponse } from "next/og";

export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;
export const OG_IMAGE_ALT = "EHR — Patient-Controlled Electronic Health Records on Base Sepolia";

const PILLS = [
  "AES-256-GCM + X25519",
  "Pinata IPFS",
  "Clinical Vitals",
  "Escrow Consultations",
] as const;

export function createSocialPreviewImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background:
            "linear-gradient(135deg, #06081F 0%, #0E1540 48%, #2E37A4 100%)",
          color: "#FFFFFF",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
          position: "relative",
        }}
      >
        {/* Soft clinical cyan accent aura */}
        <div
          style={{
            position: "absolute",
            top: "-120px",
            right: "-90px",
            width: "520px",
            height: "520px",
            borderRadius: "9999px",
            background:
              "radial-gradient(circle, rgba(0, 211, 199, 0.32) 0%, rgba(0, 211, 199, 0) 70%)",
            display: "flex",
          }}
        />

        {/* Top header strip */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            position: "relative",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "12px",
                background: "linear-gradient(135deg, #2E37A4 0%, #00D3C7 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: "1px solid rgba(255, 255, 255, 0.25)",
              }}
            >
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                <path
                  d="M3 12h4l2.5-6 4 12 2.5-6H21"
                  stroke="#FFFFFF"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "28px", fontWeight: 800, letterSpacing: "-0.02em" }}>
                EHR
              </span>
              <span style={{ fontSize: "14px", color: "#94A3B8", letterSpacing: "0.04em" }}>
                ZERO-KNOWLEDGE HEALTH PORTAL
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "10px 18px",
              borderRadius: "999px",
              background: "rgba(255, 255, 255, 0.1)",
              border: "1px solid rgba(255, 255, 255, 0.18)",
              fontSize: "16px",
              fontWeight: 600,
              color: "#E2E8F0",
            }}
          >
            <div
              style={{
                width: "10px",
                height: "10px",
                borderRadius: "999px",
                background: "#00D3C7",
                display: "flex",
              }}
            />
            Base Sepolia · Chain 84532
          </div>
        </div>

        {/* Hero text */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            maxWidth: "980px",
            position: "relative",
          }}
        >
          <div
            style={{
              fontSize: "58px",
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <span>Patient-Controlled</span>
            <span style={{ color: "#7CEEE6" }}>Electronic Health Records</span>
          </div>
          <div
            style={{
              fontSize: "24px",
              lineHeight: 1.4,
              color: "#CBD5E1",
              maxWidth: "880px",
            }}
          >
            Client-side encrypted medical vault, live on-chain clinician access grants,
            clinical vitals analytics, and smart-contract consultation escrow.
          </div>
        </div>

        {/* Bottom capability pills + footer */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255, 255, 255, 0.14)",
            paddingTop: "24px",
            position: "relative",
          }}
        >
          <div style={{ display: "flex", gap: "12px" }}>
            {PILLS.map((label) => (
              <div
                key={label}
                style={{
                  padding: "8px 16px",
                  borderRadius: "8px",
                  background: "rgba(6, 8, 31, 0.55)",
                  border: "1px solid rgba(255, 255, 255, 0.16)",
                  fontSize: "15px",
                  fontWeight: 600,
                  color: "#E2E8F0",
                  display: "flex",
                }}
              >
                {label}
              </div>
            ))}
          </div>

          <div
            style={{
              fontSize: "16px",
              fontWeight: 600,
              color: "#94A3B8",
              display: "flex",
            }}
          >
            Patient · Doctor · Admin
          </div>
        </div>
      </div>
    ),
    {
      ...OG_IMAGE_SIZE,
    },
  );
}
