import type { SVGProps } from 'react'

export interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number | string
  strokeWidth?: number | string
}

function Svg({
  size = 16,
  strokeWidth = 1.6,
  className = '',
  children,
  ...props
}: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={className}
      aria-hidden={props['aria-label'] ? undefined : true}
      {...props}
    >
      {children}
    </svg>
  )
}

export function AlertCircle(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5" />
      <path d="M12 16.5h.01" />
    </Svg>
  )
}

export function AlertTriangle(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3.5L2.5 20h19L12 3.5Z" />
      <path d="M12 9.5v5" />
      <path d="M12 17.2h.01" />
    </Svg>
  )
}

export function Archive(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="4" width="18" height="4" />
      <path d="M5 8v12h14V8" />
      <path d="M9.5 12h5" />
    </Svg>
  )
}

export function ArchiveRestore(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="4" width="18" height="4" />
      <path d="M5 8v12h14V8" />
      <path d="M12 17v-6" />
      <path d="M9.5 13.5L12 11l2.5 2.5" />
    </Svg>
  )
}

export function ArrowLeft(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M19 12H5" />
      <path d="M11 6l-6 6 6 6" />
    </Svg>
  )
}

export function ArrowRight(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </Svg>
  )
}

export function ArrowUp(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 19V5" />
      <path d="M6 11l6-6 6 6" />
    </Svg>
  )
}

export function BarChart3(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 20h16" />
      <path d="M7 20v-7" />
      <path d="M12 20V6" />
      <path d="M17 20v-10" />
    </Svg>
  )
}

export function Bell(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4l2-2Z" />
      <path d="M9.5 20h5" />
    </Svg>
  )
}

export function Calendar(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="5" width="18" height="16" />
      <path d="M3 10h18" />
      <path d="M8 3v4" />
      <path d="M16 3v4" />
    </Svg>
  )
}

export function CalendarClock(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M19 10V5H3v15h7" />
      <path d="M3 9h16" />
      <path d="M7.5 3v3" />
      <path d="M14.5 3v3" />
      <circle cx="16.5" cy="16.5" r="4.5" />
      <path d="M16.5 14v2.5h2" />
    </Svg>
  )
}

export function Check(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 12.5l4.5 4.5L19 7" />
    </Svg>
  )
}

export function CheckCheck(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 12.5l4 4L15 8" />
      <path d="M10.5 16l1.5 1.5L21 8" />
    </Svg>
  )
}

export function CheckCircle2(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.2l2.8 2.8L16.5 9" />
    </Svg>
  )
}

export function CheckSquare(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="4" width="16" height="16" />
      <path d="M8 12.2l2.8 2.8L16.5 9" />
    </Svg>
  )
}

export function ChevronDown(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 9l6 6 6-6" />
    </Svg>
  )
}

export function ChevronLeft(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M15 6l-6 6 6 6" />
    </Svg>
  )
}

export function ChevronRight(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 6l6 6-6 6" />
    </Svg>
  )
}

export function ChevronUp(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 15l6-6 6 6" />
    </Svg>
  )
}

export function Circle(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="8.5" />
    </Svg>
  )
}

export function CircleSlash(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M6 18L18 6" />
    </Svg>
  )
}

export function Clock(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </Svg>
  )
}

export function Copy(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="9" y="9" width="11" height="11" />
      <path d="M15 9V4H4v11h5" />
    </Svg>
  )
}

export function Download(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 4v11" />
      <path d="M7.5 11l4.5 4.5 4.5-4.5" />
      <path d="M4 20h16" />
    </Svg>
  )
}

export function ExternalLink(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14 4h6v6" />
      <path d="M20 4L10 14" />
      <path d="M17 13v7H4V7h7" />
    </Svg>
  )
}

export function Eye(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 12S6.5 5.5 12 5.5 21.5 12 21.5 12 17.5 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.5" />
    </Svg>
  )
}

export function EyeOff(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 4l16 16" />
      <path d="M9.8 6A9.7 9.7 0 0 1 12 5.5c5.5 0 9.5 6.5 9.5 6.5a15.3 15.3 0 0 1-3.1 3.7" />
      <path d="M6.4 8.2A15.4 15.4 0 0 0 2.5 12s4 6.5 9.5 6.5c1.3 0 2.6-.3 3.7-.8" />
    </Svg>
  )
}

export function FileCheck2(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14 3H5v18h14V8l-5-5Z" />
      <path d="M14 3v5h5" />
      <path d="M8.5 14l2.3 2.3L15.5 11.5" />
    </Svg>
  )
}

export function FileImage(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14 3H5v18h14V8l-5-5Z" />
      <path d="M14 3v5h5" />
      <path d="M8 17l3-3 2.5 2.5 2-2 2.5 2.5" />
      <circle cx="9.5" cy="11.5" r="1" />
    </Svg>
  )
}

export function FileText(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14 3H5v18h14V8l-5-5Z" />
      <path d="M14 3v5h5" />
      <path d="M8.5 12.5h7" />
      <path d="M8.5 16h5" />
    </Svg>
  )
}

export function FileUp(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14 3H5v18h14V8l-5-5Z" />
      <path d="M14 3v5h5" />
      <path d="M12 17.5v-6" />
      <path d="M9.5 14l2.5-2.5 2.5 2.5" />
    </Svg>
  )
}

export function FileWarning(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14 3H5v18h14V8l-5-5Z" />
      <path d="M14 3v5h5" />
      <path d="M12 11v4" />
      <path d="M12 17.5h.01" />
    </Svg>
  )
}

export function History(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5" />
      <path d="M4 4v4.5h4.5" />
      <path d="M12 8v4.5l3 1.5" />
    </Svg>
  )
}

export function Home(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 10.5L12 3l9 7.5" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M10 20v-5h4v5" />
    </Svg>
  )
}

export function LayoutDashboard(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="8" height="8" />
      <rect x="13" y="3" width="8" height="5" />
      <rect x="13" y="10" width="8" height="11" />
      <rect x="3" y="13" width="8" height="8" />
    </Svg>
  )
}

export function Link2(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 12h6" />
      <path d="M10 8H6a4 4 0 0 0 0 8h4" />
      <path d="M14 8h4a4 4 0 0 1 0 8h-4" />
    </Svg>
  )
}

export function Loader2(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3a9 9 0 0 1 9 9" />
      <path d="M12 21a9 9 0 0 1-9-9" opacity="0.3" />
    </Svg>
  )
}

export function Lock(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="5" y="11" width="14" height="10" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </Svg>
  )
}

export function LogOut(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M10 4H4v16h6" />
      <path d="M15 8l4 4-4 4" />
      <path d="M9 12h10" />
    </Svg>
  )
}

export function Menu(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </Svg>
  )
}

export function MessageSquare(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 4h16v12H8l-4 4V4Z" />
    </Svg>
  )
}

export function Moon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
    </Svg>
  )
}

export function MoreHorizontal(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="11" width="2" height="2" fill="currentColor" />
      <rect x="11" y="11" width="2" height="2" fill="currentColor" />
      <rect x="18" y="11" width="2" height="2" fill="currentColor" />
    </Svg>
  )
}

export function Package(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
      <path d="M4 7.5L12 12l8-4.5" />
      <path d="M12 12v9" />
    </Svg>
  )
}

export function Pencil(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 20h4l11-11-4-4L4 16v4Z" />
      <path d="M13 7l4 4" />
    </Svg>
  )
}

export function Plus(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </Svg>
  )
}

export function RefreshCw(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5" />
      <path d="M20 4v4.5h-4.5" />
    </Svg>
  )
}

export function Repeat(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 8h15l-3-3" />
      <path d="M20 16H5l3 3" />
      <path d="M4 8v3" />
      <path d="M20 16v-3" />
    </Svg>
  )
}

export function RotateCcw(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.5" />
      <path d="M4 4v4.5h4.5" />
    </Svg>
  )
}

export function Search(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </Svg>
  )
}

export function Send(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M21 3L3 11l7 2 2 7 9-17Z" />
    </Svg>
  )
}

export function Settings(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="5" width="18" height="2" opacity="0" />
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
      <rect x="7" y="5.5" width="3" height="3" fill="currentColor" stroke="none" />
      <rect x="14" y="10.5" width="3" height="3" fill="currentColor" stroke="none" />
      <rect x="9" y="15.5" width="3" height="3" fill="currentColor" stroke="none" />
    </Svg>
  )
}

export function ShieldCheck(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3L4.5 6.2v5.6c0 4.6 3.2 8.3 7.5 9.5 4.3-1.2 7.5-4.9 7.5-9.5V6.2L12 3Z" />
      <path d="M8.8 12.1l2.2 2.2 4.4-4.4" />
    </Svg>
  )
}

export function Sun(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2.5" />
      <path d="M12 18.5V21" />
      <path d="M3 12h2.5" />
      <path d="M18.5 12H21" />
      <path d="M5.6 5.6l1.8 1.8" />
      <path d="M16.6 16.6l1.8 1.8" />
      <path d="M18.4 5.6l-1.8 1.8" />
      <path d="M7.4 16.6l-1.8 1.8" />
    </Svg>
  )
}

export function Trash2(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 7h16" />
      <path d="M9 7V4h6v3" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v5" />
      <path d="M14 11v5" />
    </Svg>
  )
}

export function Unlink(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 4l16 16" />
      <path d="M10 8H6a4 4 0 0 0 0 8h4" />
      <path d="M14 8h4a4 4 0 0 1 3.5 5.9" />
    </Svg>
  )
}

export function Upload(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 15V4" />
      <path d="M7.5 8.5L12 4l4.5 4.5" />
      <path d="M4 20h16" />
    </Svg>
  )
}

export function User(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20c0-3.5 3.1-6 7-6s7 2.5 7 6" />
    </Svg>
  )
}

export function X(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </Svg>
  )
}

export function ZoomIn(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
      <path d="M11 8v6" />
      <path d="M8 11h6" />
    </Svg>
  )
}

export function ZoomOut(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
      <path d="M8 11h6" />
    </Svg>
  )
}
