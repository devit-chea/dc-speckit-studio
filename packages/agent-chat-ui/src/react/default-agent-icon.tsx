import { Icon } from "@astryxdesign/core/Icon";
import { Bot } from "lucide-react";
import { useState } from "react";

const ICON_IMG_SIZES: Record<"xsm" | "sm" | "md" | "lg", number> = {
  xsm: 14,
  sm: 16,
  md: 20,
  lg: 24,
};

export interface DefaultAgentIconProps {
  /** Optional HTTPS icon URL; non-HTTPS URLs are ignored for safety. */
  iconUrl?: string | null;
  size?: "xsm" | "sm" | "md" | "lg";
  label?: string;
}

/** Renders a safe HTTPS agent icon URL when provided, falling back to a generic Bot icon. */
export function DefaultAgentIcon({ iconUrl, size = "sm", label }: DefaultAgentIconProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const safeIconUrl = iconUrl && iconUrl.startsWith("https://") ? iconUrl : null;

  if (safeIconUrl && failedUrl !== safeIconUrl) {
    const px = ICON_IMG_SIZES[size];
    return (
      <img
        src={safeIconUrl}
        alt={label ?? ""}
        aria-hidden={label ? undefined : true}
        width={px}
        height={px}
        style={{ width: px, height: px, borderRadius: 3, objectFit: "contain", flexShrink: 0, display: "inline-block" }}
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(safeIconUrl)}
      />
    );
  }

  return <Icon icon={Bot} size={size} color="secondary" label={label} />;
}
