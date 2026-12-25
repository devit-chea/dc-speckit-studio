import { Avatar } from "@astryxdesign/core/Avatar";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Bot } from "lucide-react";
import { type ComponentProps, type JSX, type SVGProps, useId, useState } from "react";

export type HarnessBrand = "claude" | "agy" | "opencode";

type IconColor = ComponentProps<typeof Icon>["color"];
type IconSize = ComponentProps<typeof Icon>["size"];

/**
 * Normalize any agent ID, sandbox kit name, CLI command, or display label
 * into one of the built-in harness brands.
 */
export function resolveHarnessBrand(identifier: string | null | undefined): HarnessBrand | null {
  const value = identifier?.trim().toLowerCase();
  if (!value) return null;

  if (
    value === "claude" ||
    value === "claude-code" ||
    value === "anthropic" ||
    value.startsWith("claude-") ||
    value.startsWith("claude ") ||
    value.includes("/claude")
  ) {
    return "claude";
  }

  if (
    value === "agy" ||
    value === "antigravity" ||
    value.startsWith("agy-") ||
    value.startsWith("agy ") ||
    value.includes("antigravity")
  ) {
    return "agy";
  }

  if (
    value === "opencode" ||
    value === "open-code" ||
    value === "open code" ||
    value.includes("opencode")
  ) {
    return "opencode";
  }

  return null;
}

/** Official Claude starburst mark (brand terracotta #D97757, 24x24 viewBox). */
export function ClaudeLogoSvg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      data-harness-logo="claude"
      {...props}
    >
      <path
        d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"
        fill="#D97757"
        fillRule="nonzero"
      />
    </svg>
  );
}

/** Official Google Antigravity multi-color mesh mark (24x24 viewBox, instance-scoped SVG IDs). */
export function AntigravityLogoSvg(props: SVGProps<SVGSVGElement>) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = (suffix: string) => `sk-agy-${uid}-${suffix}`;

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      data-harness-logo="agy"
      {...props}
    >
      <mask
        id={id("mask")}
        maskUnits="userSpaceOnUse"
        x="0"
        y="1"
        width="24"
        height="23"
      >
        <path
          d="M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z"
          fill="#fff"
        />
      </mask>
      <g mask={`url(#${id("mask")})`}>
        <g filter={`url(#${id("f1")})`}>
          <path
            d="M-1.018-3.992c-.408 3.591 2.686 6.89 6.91 7.37 4.225.48 7.98-2.043 8.387-5.633.408-3.59-2.686-6.89-6.91-7.37-4.225-.479-7.98 2.043-8.387 5.633z"
            fill="#FFE432"
          />
        </g>
        <g filter={`url(#${id("f2")})`}>
          <path
            d="M15.269 7.747c1.058 4.557 5.691 7.374 10.348 6.293 4.657-1.082 7.575-5.653 6.516-10.21-1.058-4.556-5.691-7.374-10.348-6.292-4.657 1.082-7.575 5.653-6.516 10.21z"
            fill="#FC413D"
          />
        </g>
        <g filter={`url(#${id("f3")})`}>
          <path
            d="M-12.443 10.804c1.338 4.703 7.36 7.11 13.453 5.378 6.092-1.733 9.947-6.95 8.61-11.652C8.282-.173 2.26-2.58-3.833-.848-9.925.884-13.78 6.1-12.443 10.804z"
            fill="#00B95C"
          />
        </g>
        <g filter={`url(#${id("f4")})`}>
          <path
            d="M-7.608 14.703c3.352 3.424 9.126 3.208 12.896-.483 3.77-3.69 4.108-9.459.756-12.883C2.69-2.087-3.083-1.871-6.853 1.82c-3.77 3.69-4.108 9.458-.755 12.883z"
            fill="#00B95C"
          />
        </g>
        <g filter={`url(#${id("f5")})`}>
          <path
            d="M9.932 27.617c1.04 4.482 5.384 7.303 9.7 6.3 4.316-1.002 6.971-5.448 5.93-9.93-1.04-4.483-5.384-7.304-9.7-6.301-4.316 1.002-6.971 5.448-5.93 9.93z"
            fill="#3186FF"
          />
        </g>
        <g filter={`url(#${id("f6")})`}>
          <path
            d="M2.572-8.185C.392-3.329 2.778 2.472 7.9 4.771c5.122 2.3 11.042.227 13.222-4.63 2.18-4.855-.205-10.656-5.327-12.955-5.122-2.3-11.042-.227-13.222 4.63z"
            fill="#FBBC04"
          />
        </g>
        <g filter={`url(#${id("f7")})`}>
          <path
            d="M-3.267 38.686c-5.277-2.072 3.742-19.117 5.984-24.83 2.243-5.712 8.34-8.664 13.616-6.592 5.278 2.071 11.533 13.482 9.29 19.195-2.242 5.713-23.613 14.298-28.89 12.227z"
            fill="#3186FF"
          />
        </g>
        <g filter={`url(#${id("f8")})`}>
          <path
            d="M28.71 17.471c-1.413 1.649-5.1.808-8.236-1.878-3.135-2.687-4.531-6.201-3.118-7.85 1.412-1.649 5.1-.808 8.235 1.878s4.532 6.2 3.119 7.85z"
            fill="#749BFF"
          />
        </g>
        <g filter={`url(#${id("f9")})`}>
          <path
            d="M18.163 9.077c5.81 3.93 12.502 4.19 14.946.577 2.443-3.612-.287-9.727-6.098-13.658-5.81-3.931-12.502-4.19-14.946-.577-2.443 3.612.287 9.727 6.098 13.658z"
            fill="#FC413D"
          />
        </g>
        <g filter={`url(#${id("f10")})`}>
          <path
            d="M-.915 2.684c-1.44 3.473-.97 6.967 1.05 7.804 2.02.837 4.824-1.3 6.264-4.772 1.44-3.473.97-6.967-1.05-7.804-2.02-.837-4.824 1.3-6.264 4.772z"
            fill="#FFEE48"
          />
        </g>
      </g>
      <defs>
        <filter id={id("f1")} x="-3.288" y="-11.917" width="19.838" height="17.587" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="1.117" />
        </filter>
        <filter id={id("f2")} x="4.251" y="-13.493" width="38.9" height="38.565" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="5.4" />
        </filter>
        <filter id={id("f3")} x="-21.889" y="-10.592" width="40.955" height="36.517" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="4.591" />
        </filter>
        <filter id={id("f4")} x="-19.099" y="-10.278" width="36.632" height="36.595" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="4.591" />
        </filter>
        <filter id={id("f5")} x=".981" y="8.758" width="33.533" height="34.087" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="4.363" />
        </filter>
        <filter id={id("f6")} x="-6.143" y="-21.659" width="35.978" height="35.276" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="3.954" />
        </filter>
        <filter id={id("f7")} x="-11.96" y="-.46" width="45.114" height="46.523" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="3.531" />
        </filter>
        <filter id={id("f8")} x="10.485" y=".58" width="25.094" height="24.054" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="3.159" />
        </filter>
        <filter id={id("f9")} x="5.833" y="-12.467" width="33.508" height="30.007" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="2.669" />
        </filter>
        <filter id={id("f10")} x="-8.355" y="-8.876" width="22.194" height="26.151" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="3.303" />
        </filter>
      </defs>
    </svg>
  );
}

/** Official OpenCode two-tone mark from anomalyco/opencode, centered in a 24x24 viewBox. */
export function OpenCodeLogoSvg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      data-harness-logo="opencode"
      {...props}
    >
      <g transform="translate(4 2)">
        <path d="M12 16H4V8H12V16Z" fill="currentColor" fillOpacity={0.38} />
        <path d="M12 4H4V16H12V4ZM16 20H0V0H16V20Z" fill="currentColor" />
      </g>
    </svg>
  );
}

const HARNESS_LOGO_COMPONENTS: Record<HarnessBrand, (props: SVGProps<SVGSVGElement>) => JSX.Element> = {
  claude: ClaudeLogoSvg,
  agy: AntigravityLogoSvg,
  opencode: OpenCodeLogoSvg,
};

const ICON_IMG_SIZES: Record<NonNullable<IconSize>, number> = {
  xsm: 14,
  sm: 16,
  md: 20,
  lg: 24,
};

interface HarnessLogoProps {
  /** Agent ID, sandbox kit ID, or display name (e.g. "claude", "claude-code", "agy", "opencode"). */
  harness?: string | null;
  /** Optional HTTPS icon URL (e.g. from the ACP Registry) rendered when no built-in brand matches. */
  iconUrl?: string | null;
  size?: IconSize;
  /** Color used for the fallback Bot icon when the harness isn't a known brand. */
  fallbackColor?: IconColor;
  /** Accessible label for standalone logos; omit when paired with adjacent text. */
  label?: string;
}

/** Renders the official SVG logo for built-in harnesses, an HTTPS registry icon, or a fallback Bot icon. */
export function HarnessLogo({ harness, iconUrl, size = "sm", fallbackColor = "secondary", label }: HarnessLogoProps) {
  const brand = resolveHarnessBrand(harness);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (brand) {
    return (
      <Icon
        icon={HARNESS_LOGO_COMPONENTS[brand]}
        size={size}
        color={brand === "opencode" ? "primary" : "inherit"}
        label={label}
      />
    );
  }

  const safeIconUrl = iconUrl && iconUrl.startsWith("https://") ? iconUrl : null;
  if (safeIconUrl && failedUrl !== safeIconUrl) {
    const px = ICON_IMG_SIZES[size ?? "sm"] ?? 16;
    return (
      <img
        src={safeIconUrl}
        alt={label ?? ""}
        aria-hidden={label ? undefined : true}
        width={px}
        height={px}
        className="sk-harness-icon-img"
        style={{ width: px, height: px, borderRadius: 3, objectFit: "contain", flexShrink: 0, display: "inline-block" }}
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(safeIconUrl)}
      />
    );
  }

  return <Icon icon={Bot} size={size} color={fallbackColor} label={label} />;
}

interface HarnessAvatarProps {
  harness?: string | null;
  label: string;
  size?: "sm" | "md";
}

/** Circular chat/profile avatar displaying the harness's real SVG logo, falling back to Astryx Avatar. */
export function HarnessAvatar({ harness, label, size = "md" }: HarnessAvatarProps) {
  const brand = resolveHarnessBrand(harness ?? label);
  if (!brand) {
    return <Avatar name={label} size={size} />;
  }
  const pixelSize = size === "sm" ? 24 : 36;
  return (
    <HStack
      align="center"
      justify="center"
      width={pixelSize}
      height={pixelSize}
      className="sk-harness-avatar"
    >
      <HarnessLogo harness={brand} size={size === "sm" ? "xsm" : "md"} label={label} />
    </HStack>
  );
}
