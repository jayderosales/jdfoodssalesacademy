/**
 * Company logo from Settings → Branding (any shape: the oval JD Foods logo is shown at the given height, natural width).
 * Falls back to a placeholder mark in the brand colours until a logo is uploaded.
 */
export function Logo({ size = 32, src }: { size?: number; src?: string | null }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- public storage URL, tiny image
    return <img src={src} alt="JD Foods" style={{ height: size, width: "auto", maxWidth: size * 3 }} className="object-contain" />;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="JD Foods">
      <rect width="48" height="48" rx="12" fill="var(--brand-primary)" />
      <circle cx="38" cy="10" r="6" fill="var(--brand-accent)" />
      <text x="24" y="31" textAnchor="middle" fontSize="18" fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif">
        JD
      </text>
    </svg>
  );
}
