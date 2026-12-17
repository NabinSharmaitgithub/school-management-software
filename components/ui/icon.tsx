"use client";
import {
  Archive, Armchair, ArrowLeft, BadgeCheck, BedDouble, BookOpen, Building2, Bus,
  CalendarDays, CalendarX, Check, ChevronLeft, ChevronRight, CircleCheck, CircleHelp,
  CirclePlus, ClipboardCheck, ClipboardList, Clock, CreditCard, Download, Eye, FilePen,
  Filter, GripVertical, Info, KeyRound, Landmark, LayoutGrid, ListPlus, LoaderCircle,
  LogOut, Mail, MapPin, Megaphone, MessageSquarePlus, Minus, Paperclip, Pencil, Phone,
  Plus, Printer, ReceiptText, RotateCcw, Route, Save, School, Search, Send, Settings,
  Shield, Trash2, TriangleAlert, Undo2, Upload, User, UserMinus, UserPlus, UserX,
  Users, Utensils, Video, Wallet, Wrench, X, Zap, DoorOpen, ChartColumn,
  type LucideIcon,
} from "lucide-react";

/** Legacy Material Symbols name -> Lucide component (single icon system). */
const MAP: Record<string, LucideIcon> = {
  account_balance: Landmark, add: Plus, add_card: CreditCard, add_circle: CirclePlus,
  add_comment: MessageSquarePlus, add_road: Route, archive: Archive, arrow_back: ArrowLeft,
  assignment: ClipboardList, assignment_return: Undo2, assignment_turned_in: ClipboardCheck,
  attach_file: Paperclip, badge: BadgeCheck, bed: BedDouble, bolt: Zap, book_4: BookOpen,
  build: Wrench, calendar_month: CalendarDays, call: Phone, campaign: Megaphone,
  check: Check, check_circle: CircleCheck, chevron_left: ChevronLeft,
  chevron_right: ChevronRight, close: X, delete: Trash2, department: Building2,
  directions_bus: Bus, download: Download, drag_indicator: GripVertical, edit: Pencil,
  edit_document: FilePen, edit_square: FilePen, event_busy: CalendarX, event_seat: Armchair,
  filter_list: Filter, grid_on: LayoutGrid, groups: Users, groups_2: Users, info: Info,
  lock_reset: KeyRound, logout: LogOut, lunch: Utensils, mail: Mail, meeting_room: DoorOpen,
  monitoring: ChartColumn, payments: Wallet, person: User, person_add: UserPlus,
  person_off: UserX, person_remove: UserMinus, pin_drop: MapPin, playlist_add: ListPlus,
  print: Printer, progress_activity: LoaderCircle, receipt_long: ReceiptText, remove: Minus,
  restore: RotateCcw, save: Save, schedule: Clock, school: School, search: Search,
  send: Send, settings: Settings, shield: Shield, upload_file: Upload, videocam: Video,
  visibility: Eye, warning: TriangleAlert,
};

export function Icon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  const Cmp = MAP[name] ?? CircleHelp;
  return <Cmp className={className} aria-hidden="true" />;
}
