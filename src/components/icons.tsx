import { useId, type SVGProps } from "react";

/** Hand-drawn, SF-Symbols-like line icons. 24px grid, 1.6 stroke, round joins. */
type P = SVGProps<SVGSVGElement> & { size?: number };

const make = (children: React.ReactNode, filled = false) =>
  function Icon({ size = 20, ...rest }: P) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke={filled ? "none" : "currentColor"} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" {...rest}>
        {children}
      </svg>
    );
  };

export const IconHolder = make(<><path d="M3.5 8.5a2.5 2.5 0 0 1 2.5-2.5h12a2.5 2.5 0 0 1 2.5 2.5v9A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5z" /><path d="M6.5 6V5a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 17.500 5v1" /><path d="M3.5 12h5.200a1 1 0 0 1 .9.6 2.600 2.600 0 0 0 4.800 0 1 1 0 0 1 .9-.6h5.200" /></>);
export const IconCards = make(<><rect x="3" y="7" width="15" height="10.500" rx="2.200" /><path d="M7 4.200h11.500A2.500 2.500 0 0 1 21 6.700v7.800" /><path d="M6.200 13.800h4" /></>);
export const IconSparkle = make(<><path d="M10 3.500c.5 3.600 2 5.100 5.600 5.600-3.600.5-5.100 2-5.600 5.600-.5-3.600-2-5.100-5.600-5.600 3.600-.5 5.100-2 5.600-5.600z" /><path d="M17.800 14.200c.3 1.900 1.100 2.700 3 3-1.900.3-2.700 1.100-3 3-.3-1.900-1.100-2.700-3-3 1.900-.3 2.700-1.100 3-3z" /></>);
export const IconGallery = make(<><rect x="3.500" y="3.500" width="7" height="7" rx="1.800" /><rect x="13.500" y="3.500" width="7" height="7" rx="1.800" /><rect x="3.500" y="13.500" width="7" height="7" rx="1.800" /><rect x="13.500" y="13.500" width="7" height="7" rx="1.800" /></>);
export const IconSettings = make(<><path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="17" r="2" /></>);
export const IconPlus = make(<path d="M12 5v14M5 12h14" />);
export const IconShare = make(<><path d="M12 15V3.500M8 7l4-3.500L16 7" /><path d="M7.500 10.500H6.500a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1" /></>);
export const IconQr = make(<><rect x="3.500" y="3.500" width="6.500" height="6.500" rx="1.200" /><rect x="14" y="3.500" width="6.500" height="6.500" rx="1.200" /><rect x="3.500" y="14" width="6.500" height="6.500" rx="1.200" /><path d="M14 14h2.500v2.500H14zM18.500 14h2M14 18.500v2M17.500 17.500h3v3h-3z" /></>);
export const IconPrint = make(<><path d="M7 8V4h10v4" /><rect x="3.500" y="8" width="17" height="8.500" rx="2" /><path d="M7 13.500h10V20H7z" /></>);
export const IconTrash = make(<><path d="M4.500 6.500h15M9.500 6.500V4.500h5v2M6.500 6.500l.8 12a1.600 1.600 0 0 0 1.600 1.500h6.200a1.600 1.600 0 0 0 1.600-1.500l.8-12" /><path d="M10 10.500v6M14 10.500v6" /></>);
export const IconCheck = make(<path d="M5 12.500l4.500 4.500L19 7.500" />);
export const IconChevronLeft = make(<path d="M14.500 5.500L8 12l6.500 6.500" />);
export const IconChevronRight = make(<path d="M9.500 5.500L16 12l-6.500 6.500" />);
export const IconChevronDown = make(<path d="M5.500 9.500L12 16l6.500-6.500" />);
export const IconClose = make(<path d="M6 6l12 12M18 6L6 18" />);
export const IconLink = make(<><path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1" /><path d="M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1" /></>);
export const IconCopy = make(<><rect x="8" y="8" width="12" height="12" rx="2.500" /><path d="M16 8V6.500A2.500 2.500 0 0 0 13.500 4h-7A2.500 2.500 0 0 0 4 6.500v7A2.500 2.500 0 0 0 6.500 16H8" /></>);
export const IconDownload = make(<><path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500" /><path d="M5 19.500h14" /></>);
export const IconFlip = make(<><path d="M4 9a8 8 0 0 1 14.500-3.500L20 7" /><path d="M20 3.500V7h-3.500" /><path d="M20 15a8 8 0 0 1-14.500 3.500L4 17" /><path d="M4 20.500V17h3.500" /></>);
export const IconStar = make(<path d="M12 3.800l2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8z" />);
export const IconStarFill = make(<path d="M12 3.200l2.700 5.500 6 .9-4.400 4.200 1.100 6-5.400-2.900-5.400 2.900 1.100-6L3.300 9.600l6-.9z" />, true);
export const IconLock = make(<><rect x="5" y="10.500" width="14" height="9.500" rx="2.500" /><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500" /></>);
export const IconGlobe = make(<><circle cx="12" cy="12" r="8.500" /><path d="M3.500 12h17M12 3.500c2.500 2.300 3.800 5.100 3.800 8.500s-1.300 6.200-3.800 8.500c-2.500-2.300-3.800-5.100-3.800-8.500S9.500 5.800 12 3.500z" /></>);
export const IconMail = make(<><rect x="3.500" y="5.500" width="17" height="13" rx="2.500" /><path d="M4 7.500l8 6 8-6" /></>);
export const IconPhone = make(<path d="M6.500 3.800h2.700l1.500 4-2 1.500a11 11 0 0 0 6 6l1.500-2 4 1.500v2.700a2 2 0 0 1-2.200 2A16.500 16.500 0 0 1 4.500 6a2 2 0 0 1 2-2.200z" />);
export const IconUser = make(<><circle cx="12" cy="8.500" r="3.800" /><path d="M4.500 20a7.500 7.500 0 0 1 15 0" /></>);
export const IconContact = make(<><rect x="3.500" y="4.500" width="17" height="15" rx="2.500" /><circle cx="9" cy="10.500" r="2" /><path d="M5.800 16a3.400 3.400 0 0 1 6.400 0M14.500 9.500h3.500M14.500 13h3.500" /></>);
export const IconUpload = make(<><path d="M12 15.500V4.500M7.500 9l4.500-4.500L16.500 9" /><path d="M5 19.500h14" /></>);
export const IconImage = make(<><rect x="3.500" y="4.500" width="17" height="15" rx="2.500" /><circle cx="8.500" cy="9.500" r="1.500" /><path d="M4 17l4.800-4.500 3.400 3 3-2.700L20 17" /></>);
export const IconSearch = make(<><circle cx="11" cy="11" r="6.500" /><path d="M16 16l4 4" /></>);
export const IconExternal = make(<><path d="M13.500 4.500h6v6M19.500 4.500L11 13" /><path d="M10 6.500H7A2.500 2.500 0 0 0 4.500 9v8A2.500 2.500 0 0 0 7 19.500h8a2.500 2.500 0 0 0 2.500-2.500v-3" /></>);
export const IconLogout = make(<><path d="M14 4.500H7.500A2.500 2.500 0 0 0 5 7v10a2.500 2.500 0 0 0 2.500 2.500H14" /><path d="M10.500 12h9M16.500 8.500L20 12l-3.500 3.500" /></>);
export const IconEdit = make(<><path d="M14.500 5.500l4 4L8.500 19.500l-4.500.5.500-4.500z" /><path d="M12.500 7.500l4 4" /></>);
export const IconNote = make(<><path d="M5 4.500h14v10l-5 5H5z" /><path d="M14 19.500v-5h5M8.500 9h7M8.500 12.500h4" /></>);
export const IconGem = make(<><path d="M7 4.500h10l3.500 5L12 20 3.500 9.500z" /><path d="M3.500 9.500h17M9.500 4.500L8 9.500l4 10.500 4-10.500-1.500-5" /></>);
export const IconWand = make(<><path d="M5 19L15.500 8.500M14 7l3 3" /><path d="M18 3.500v3M16.500 5h3M8 4v2M7 5h2M19 13v2M18 14h2" /></>);
export const IconArrowRight = make(<path d="M4.500 12h15M13.500 6l6 6-6 6" />);
export const IconEye = make(<><path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z" /><circle cx="12" cy="12" r="3" /></>);
export const IconLayers = make(<><path d="M12 3.500l8.500 4.500L12 12.500 3.500 8z" /><path d="M3.500 12L12 16.500 20.500 12M3.500 16L12 20.500 20.500 16" /></>);
/** A phone with an arrow coming down into it: "get the app". Our own drawing, not a store badge. */
export const IconPhoneDown = make(<><rect x="6.500" y="2.500" width="11" height="19" rx="2.600" /><path d="M12 7.500v7M9.200 11.800l2.800 2.800 2.800-2.800" /><path d="M10.200 18h3.600" /></>);
/** A phone leaning over, with motion arcs: the card follows the phone's tilt. */
export const IconTilt = make(<><rect x="8" y="4.500" width="8" height="15" rx="2" transform="rotate(16 12 12)" /><path d="M4.200 9.500a8.500 8.500 0 0 0-.2 5.500M19.800 9a8.500 8.500 0 0 1 .2 5.500" /></>);
export const IconMore = make(<><circle cx="5.500" cy="12" r="1.600" /><circle cx="12" cy="12" r="1.600" /><circle cx="18.500" cy="12" r="1.600" /></>, true);

/** Pocket Cards mark: two stacked cards in a pocket. */
export function Logo({ size = 26 }: { size?: number }) {
  const pcl = `pcl${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden focusable="false">
      <defs>
        <linearGradient id={pcl} x1="4" y1="3" x2="24" y2="25" gradientUnits="userSpaceOnUse">
          <stop stopColor="#f7f4ee" />
          <stop offset="1" stopColor="#d8c3a0" />
        </linearGradient>
      </defs>
      <rect x="6.500" y="4" width="15" height="10" rx="2.200" stroke={`url(#${pcl})`} strokeWidth="1.500" opacity="0.5" />
      <rect x="4.800" y="7.500" width="18.400" height="11" rx="2.400" stroke={`url(#${pcl})`} strokeWidth="1.500" opacity="0.8" />
      <path d="M3 13.500a2.500 2.500 0 0 1 2.500-2.500h4.200c.7 0 1.300.4 1.600 1a3 3 0 0 0 5.400 0c.3-.6.9-1 1.600-1h4.200a2.500 2.500 0 0 1 2.500 2.500v7A3.500 3.500 0 0 1 21.500 24h-15A3.500 3.500 0 0 1 3 20.500z" fill={`url(#${pcl})`} />
    </svg>
  );
}
