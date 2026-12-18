import {
  BarChart3,
  BookOpen,
  Building2,
  Bus,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  FileText,
  FolderOpen,
  GraduationCap,
  HeartHandshake,
  LifeBuoy,
  IdCard,
  Landmark,
  LayoutDashboard,
  Library,
  Megaphone,
  NotebookPen,
  ReceiptText,
  Settings,
  Share2,
  ShieldCheck,
  TrendingUp,
  User,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type NavRole = "Admin" | "Teacher" | "Student" | "Parent" | null;

export type NavItem = {
  label: string;
  icon: LucideIcon;
  href: string;
  group: string;
  /** Roles allowed to see/open this page. Fail-closed: unlisted = no access. */
  roles: Exclude<NavRole, null>[];
};

const ADMIN: NavItem["roles"] = ["Admin"];
const ADMIN_TEACHER: NavItem["roles"] = ["Admin", "Teacher"];
const TEACHER: NavItem["roles"] = ["Teacher"];
const FAMILY: NavItem["roles"] = ["Student", "Parent"];
const EVERYONE: NavItem["roles"] = ["Admin", "Teacher", "Student", "Parent"];

/**
 * Grouped navigation from the approved mockups
 * (Overview / People / Academics / Finance / Operations / Documents / System).
 * Access is an explicit allow-list per item: an unknown or missing role
 * matches nothing and gets no navigation at all (least privilege) instead of
 * falling through to the admin menu.
 */
export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/dashboard", group: "Overview", roles: EVERYONE },
  { label: "My Class", icon: Users, href: "/dashboard/my-class", group: "Overview", roles: TEACHER },
  { label: "My Attendance", icon: CalendarCheck, href: "/dashboard/my-attendance", group: "Overview", roles: TEACHER },

  { label: "Students", icon: GraduationCap, href: "/dashboard/students", group: "People", roles: ADMIN_TEACHER },
  { label: "Teachers & Staff", icon: ClipboardList, href: "/dashboard/staff", group: "People", roles: ADMIN_TEACHER },
  { label: "Guardians", icon: HeartHandshake, href: "/dashboard/guardians", group: "People", roles: ADMIN_TEACHER },
  { label: "Assign Teachers", icon: UserCog, href: "/dashboard/assignments", group: "People", roles: ADMIN },

  { label: "Classes & Subjects", icon: BookOpen, href: "/dashboard/academics", group: "Academics", roles: ADMIN },
  { label: "Attendance", icon: CalendarCheck, href: "/dashboard/attendance", group: "Operations", roles: ADMIN_TEACHER },
  { label: "Attendance Reports", icon: BarChart3, href: "/dashboard/attendance-reports", group: "Operations", roles: ADMIN_TEACHER },
  { label: "Results", icon: NotebookPen, href: "/dashboard/marks", group: "Academics", roles: ADMIN_TEACHER },
  { label: "Exams", icon: CalendarClock, href: "/dashboard/exam-schedules", group: "Academics", roles: ADMIN },
  { label: "Timetable", icon: CalendarDays, href: "/dashboard/timetable", group: "Academics", roles: ADMIN },
  { label: "Report Cards", icon: FileText, href: "/dashboard/report-cards", group: "Academics", roles: ADMIN_TEACHER },
  { label: "Promotion", icon: TrendingUp, href: "/dashboard/promotion", group: "Academics", roles: ADMIN_TEACHER },

  { label: "Fee Management", icon: Wallet, href: "/dashboard/finance", group: "Finance", roles: ADMIN },
  { label: "My Fees", icon: ReceiptText, href: "/dashboard/my-fees", group: "Finance", roles: FAMILY },

  { label: "Communications", icon: Megaphone, href: "/dashboard/communications", group: "Operations", roles: ADMIN_TEACHER },
  { label: "Social Media", icon: Share2, href: "/dashboard/social", group: "Operations", roles: ADMIN_TEACHER },
  { label: "Library", icon: Library, href: "/dashboard/library", group: "Operations", roles: ADMIN },
  { label: "Transport", icon: Bus, href: "/dashboard/transport", group: "Operations", roles: ADMIN },
  { label: "Hostel", icon: Building2, href: "/dashboard/hostel", group: "Operations", roles: ADMIN },

  { label: "Reports & Files", icon: FolderOpen, href: "/dashboard/documents", group: "Documents", roles: ADMIN_TEACHER },
  { label: "ID Cards", icon: IdCard, href: "/dashboard/id-cards", group: "Documents", roles: ADMIN_TEACHER },

  { label: "Analytics", icon: ClipboardCheck, href: "/dashboard/analytics", group: "System", roles: ADMIN },
  { label: "IEMIS (CEHRD)", icon: Landmark, href: "/dashboard/iemis", group: "System", roles: ADMIN },
  { label: "Settings", icon: Settings, href: "/dashboard/settings", group: "System", roles: ADMIN },
  { label: "Users & Roles", icon: ShieldCheck, href: "/dashboard/admin-settings", group: "System", roles: ADMIN },
  { label: "My Account", icon: User, href: "/dashboard/my-account", group: "System", roles: EVERYONE },
  { label: "Help & Support", icon: LifeBuoy, href: "/dashboard/help", group: "System", roles: EVERYONE },
];

export const NAV_GROUP_ORDER = [
  "Overview",
  "People",
  "Academics",
  "Finance",
  "Operations",
  "Documents",
  "System",
] as const;

export function isKnownRole(role: unknown): role is Exclude<NavRole, null> {
  return role === "Admin" || role === "Teacher" || role === "Student" || role === "Parent";
}

/** Items this role may see. Unknown/null role → empty (fail closed). */
export function navItemsFor(role: NavRole): NavItem[] {
  if (!isKnownRole(role)) return [];
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}

/** Visible items grouped in mockup order; empty groups are dropped. */
export function navGroupsFor(role: NavRole): { group: string; items: NavItem[] }[] {
  const items = navItemsFor(role);
  return NAV_GROUP_ORDER.map((group) => ({
    group,
    items: items.filter((item) => item.group === group),
  })).filter((g) => g.items.length > 0);
}

/**
 * True when `pathname` belongs to a nav page this role may not open.
 * Sub-routes inherit their parent item's access (longest href wins, so
 * /dashboard/students/new follows Students). Unknown role: everything
 * except the dashboard root is restricted.
 */
/** Routes with no nav item of their own, gated explicitly (fail-closed
 *  instead of the old unknown-route = allowed fallthrough). Invoice
 *  detail is linked only from Finance (Admin); fee data is not teacher
 *  scope in firestore.rules either. */
const EXTRA_ROUTE_ROLES: { prefix: string; roles: Exclude<NavRole, null>[] }[] = [
  { prefix: "/dashboard/invoices", roles: ["Admin"] },
];

export function isRestrictedFor(role: NavRole, pathname: string): boolean {
  if (!isKnownRole(role)) return pathname !== "/dashboard";
  const extra = EXTRA_ROUTE_ROLES.find(
    (r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`)
  );
  if (extra) return !extra.roles.includes(role);
  const match = NAV_ITEMS.filter(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  ).sort((a, b) => b.href.length - a.href.length)[0];
  if (!match) return false;
  return !match.roles.includes(role);
}
