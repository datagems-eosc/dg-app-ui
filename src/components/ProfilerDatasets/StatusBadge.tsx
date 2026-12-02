import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  type LucideIcon,
  RefreshCw,
} from "lucide-react";
import type { ProfilingStatus } from "@/types/profiler";

interface StatusPresentation {
  label: string;
  icon: LucideIcon;
  className: string;
}

const STATUS_PRESENTATION: Record<ProfilingStatus, StatusPresentation> = {
  profiled: {
    label: "Profiled",
    icon: CheckCircle2,
    className: "bg-emerald-50 text-emerald-700",
  },
  pending: {
    label: "Pending",
    icon: Clock,
    className: "bg-amber-50 text-amber-700",
  },
  stale: {
    label: "Stale",
    icon: RefreshCw,
    className: "bg-slate-100 text-slate-600",
  },
  failed: {
    label: "Failed",
    icon: AlertTriangle,
    className: "bg-rose-50 text-rose-700",
  },
};

export function StatusBadge({ status }: { status: ProfilingStatus }) {
  const { label, icon: Icon, className } = STATUS_PRESENTATION[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-descriptions-12-medium ${className}`}
    >
      <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
      {label}
    </span>
  );
}
