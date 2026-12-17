import type { PropsWithChildren, SVGProps } from "react"

/** 24×24 透明框、本体 18px、线宽 1.5、currentColor、纯描边。 */
export type IconProps = SVGProps<SVGSVGElement>

function Icon({ children, ...rest }: PropsWithChildren<IconProps>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  )
}

/** 产品标记：渐变底上的对话气泡与对勾，对应站点 favicon。 */
export const BrandMarkIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      d="M12 2.7C6.6 2.7 2.3 6.3 2.3 10.8c0 2.6 1.5 4.9 3.8 6.4L6 21.3l5-1.6c.3.1.7.1 1 .1 5.4 0 9.7-3.6 9.7-8.1S17.4 2.7 12 2.7Z"
      fill="currentColor"
      stroke="none"
    />
    <path
      d="m8.1 10.9 2.5 2.5 5.1-5"
      fill="none"
      stroke="#FFFFFF"
      strokeWidth={2.2}
    />
  </Icon>
)

export const PlusIcon = (props: IconProps) => (
  <Icon {...props}><path d="M12 3v18M3 12h18" /></Icon>
)

export const PlayIcon = (props: IconProps) => (
  <Icon {...props}><path d="M7 3.5 20 12 7 20.5z" /></Icon>
)

export const PauseIcon = (props: IconProps) => (
  <Icon {...props}><path d="M8 3v18M16 3v18" /></Icon>
)

export const StopIcon = (props: IconProps) => (
  <Icon {...props}><rect x="5" y="5" width="14" height="14" rx="2" /></Icon>
)

export const PencilIcon = (props: IconProps) => (
  <Icon {...props}><path d="M3 21h4L21 7l-4-4L3 17v4zM14.5 5.5l4 4" /></Icon>
)

export const ClockIcon = (props: IconProps) => (
  <Icon {...props}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></Icon>
)

export const KeyIcon = (props: IconProps) => (
  <Icon {...props}><circle cx="8" cy="12" r="5" /><path d="M13 12h8M18 12v4M21 12v3" /></Icon>
)

export const SlidersIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 7h16M4 12h16M4 17h16" />
    <circle cx="9" cy="7" r="2" /><circle cx="15" cy="12" r="2" /><circle cx="8" cy="17" r="2" />
  </Icon>
)

export const SunIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="4.5" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
  </Icon>
)

export const MoonIcon = (props: IconProps) => (
  <Icon {...props}><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" /></Icon>
)

export const MonitorIcon = (props: IconProps) => (
  <Icon {...props}><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M9 21h6M12 17v4" /></Icon>
)

export const CloseIcon = (props: IconProps) => (
  <Icon {...props}><path d="M3 3 21 21M21 3 3 21" /></Icon>
)

export const CrossIcon = CloseIcon

export const ChevronLeftIcon = (props: IconProps) => (
  <Icon {...props}><path d="M15 4 7 12l8 8" /></Icon>
)

export const ChevronRightIcon = (props: IconProps) => (
  <Icon {...props}><path d="M9 4 17 12 9 20" /></Icon>
)

export const ChevronDownIcon = (props: IconProps) => (
  <Icon {...props}><path d="M4 9 12 17 20 9" /></Icon>
)

export const MoreIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="5" cy="12" r="1.35" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none" />
    <circle cx="19" cy="12" r="1.35" fill="currentColor" stroke="none" />
  </Icon>
)

export const CheckIcon = (props: IconProps) => (
  <Icon {...props}><path d="M4 12.5 9 17.5 20 6.5" /></Icon>
)

export const MinusIcon = (props: IconProps) => (
  <Icon {...props}><path d="M4 12h16" /></Icon>
)

export const TrashIcon = (props: IconProps) => (
  <Icon {...props}><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" /></Icon>
)

export const FileIcon = (props: IconProps) => (
  <Icon {...props}><path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" /></Icon>
)

export const HomeIcon = (props: IconProps) => (
  <Icon {...props}><path d="M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-5h4v5" /></Icon>
)

export const ListIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8 6h12M8 12h12M8 18h12" />
    <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
  </Icon>
)

export const CodeIcon = (props: IconProps) => (
  <Icon {...props}><path d="M8 7 3 12l5 5M16 7l5 5-5 5M14 4l-4 16" /></Icon>
)

export const HistoryIcon = (props: IconProps) => (
  <Icon {...props}><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 8v4l3.5 2" /></Icon>
)

export const ChartIcon = (props: IconProps) => (
  <Icon {...props}><path d="M3 20h18M6 20v-7M12 20V5M18 20v-10" /></Icon>
)

export const SparkIcon = (props: IconProps) => (
  <Icon {...props}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z" /></Icon>
)

export const SearchIcon = (props: IconProps) => (
  <Icon {...props}><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></Icon>
)

export const MenuIcon = (props: IconProps) => (
  <Icon {...props}><path d="M3 6h18M3 12h18M3 18h18" /></Icon>
)

export const RefreshIcon = (props: IconProps) => (
  <Icon {...props}><path d="M20 11a8 8 0 1 0-2.3 6.7M20 4v7h-7" /></Icon>
)

export const ExternalIcon = (props: IconProps) => (
  <Icon {...props}><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" /></Icon>
)

export const AlertIcon = (props: IconProps) => (
  <Icon {...props}><path d="M12 4 2.5 20h19zM12 10v5M12 17h.01" /></Icon>
)

export const SettingsIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21h-4v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3v-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3h4v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21v4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Icon>
)


export const CopyIcon = (props: IconProps) => (
  <Icon {...props}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></Icon>
)

export const DownloadIcon = (props: IconProps) => (
  <Icon {...props}><path d="M12 3v12M7 11l5 5 5-5M4 20h16" /></Icon>
)

export const LinkIcon = (props: IconProps) => (
  <Icon {...props}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7L11 7.3M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l2-2" /></Icon>
)

export const SpinnerIcon = (props: IconProps) => (
  <Icon {...props} className={"spin " + (props.className ?? "")}><path d="M12 3a9 9 0 1 0 9 9" /></Icon>
)

/** 睁眼：明文可视。 */
export const EyeIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 12c2.2-3.6 5.3-5.5 9-5.5s6.8 1.9 9 5.5c-2.2 3.6-5.3 5.5-9 5.5s-6.8-1.9-9-5.5z" />
    <circle cx="12" cy="12" r="2.5" />
  </Icon>
)

/** 闭眼（斜线）：明文已隐藏。 */
export const EyeOffIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 3 21 21" />
    <path d="M10.6 6.5a10.7 10.7 0 0 1 1.4-.1c3.7 0 6.8 1.9 9 5.6-1 1.7-2.4 3-4 3.8" />
    <path d="M6.4 8.3A10.7 10.7 0 0 0 3 12c2.2 3.6 5.3 5.5 9 5.5 1.3 0 2.5-.2 3.6-.6" />
    <path d="M10 10a2.8 2.8 0 0 0 4 4" />
  </Icon>
)

export const CalendarIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="3" y="5" width="18" height="16" rx="2.5" />
    <path d="M8 3v4M16 3v4M3 10h18" />
    <path d="m8.5 15 2.3 2.3 4.7-4.6" />
  </Icon>
)

export const GiftIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 11h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" />
    <path d="M3 7.5h18V11H3zM12 7.5V21" />
    <path d="M12 7.5C10.5 4.5 8.8 3.5 7.5 4.4 6.3 5.2 7 7 9 7.5zM12 7.5c1.5-3 3.2-4 4.5-3.1 1.2.8.5 2.6-1.5 3.1z" />
  </Icon>
)

export const BellIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 9a6 6 0 0 1 12 0c0 4 1.5 5.5 2.5 6.5H3.5C4.5 14.5 6 13 6 9z" />
    <path d="M10 19a2 2 0 0 0 4 0" />
  </Icon>
)
