import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { MouseEventHandler } from "react";
import { createUrl } from "@/lib/utils";

interface MenuItemProps {
  href: string;
  icon: LucideIcon;
  label: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  className?: string;
}

export function MenuItem({
  href,
  icon: Icon,
  label,
  onClick,
  className = "",
}: MenuItemProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  let isActive =
    pathname === href ||
    (href === "/collections" && pathname?.startsWith("/collections/custom/"));
  // Special case: for browse, treat as inactive when a collection is selected via query param
  if ((href === "/browse" || href === "/chat") && isActive) {
    const collectionId = searchParams?.get("collection");
    if (collectionId) {
      isActive = false;
    }
  }

  return (
    <div className="flex flex-start gap-4 pr-5">
      <div className="flex items-center justify-center">
        <div
          className={`bg-blue-500 w-1 h-[32px] rounded-r-[4px] ${
            isActive ? "bg-blue-600" : "bg-white"
          }`}
        />
      </div>
      <Link
        href={createUrl(href)}
        aria-current={isActive ? "page" : undefined}
        className={`flex-1 flex items-center px-3 py-2 text-body-16-medium rounded-lg transition-colors relative text-gray-750 ${
          isActive ? "bg-blue-75" : "hover:bg-slate-75"
        } ${className}`}
        onClick={onClick}
      >
        <Icon
          className={`w-5 h-5 mr-2 ${isActive ? "text-blue-850" : "text-icon"}`}
          strokeWidth={1.25}
        />
        <span className="truncate max-w-[165px]">{label}</span>
      </Link>
    </div>
  );
}
