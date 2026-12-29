"use client";

import {
  Calculator,
  Check,
  CloudSun,
  Folder,
  GraduationCap,
  Languages,
  PackagePlus,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { APP_ROUTES } from "@/config/appUrls";
import type { ShownError } from "@/lib/gatewayError";
import { cn } from "@/lib/utils";
import type { ApiCollection, Collection } from "@/types/collection";
import { Button } from "./Button";
import { ErrorMessage } from "./ErrorMessage";

interface CollectionsDropdownProps {
  collections: {
    apiCollections: Collection[];
    collections: Collection[];
    extraCollections: ApiCollection[];
    isLoading: boolean;
    failure?: {
      error: ShownError;
      scope: "platform" | "all";
      retry: () => void;
    };
  };
  selectedCollection: Collection | null;
  onSelectCollection: (collection: Collection | null) => void;
  disabled?: boolean;
}

interface CollectionItemProps {
  collection: Collection | ApiCollection | null;
  isSelected: boolean;
  managed?: boolean;
  onClick: () => void;
}

const getCollectionIcon = (code?: string, className?: string) => {
  const baseClasses = "w-4 h-4 shrink-0 text-icon";
  const finalClasses = className ? `${baseClasses} ${className}` : baseClasses;

  switch (code?.toLowerCase()) {
    case "weather":
    case "meteo":
      return <CloudSun strokeWidth={1.25} className={finalClasses} />;
    case "math":
    case "mathe":
      return <Calculator strokeWidth={1.25} className={finalClasses} />;
    case "lifelong":
    case "learning":
      return <GraduationCap strokeWidth={1.25} className={finalClasses} />;
    case "language":
    case "languages":
      return <Languages strokeWidth={1.25} className={finalClasses} />;
    default:
      return <Folder strokeWidth={1.5} className={finalClasses} />;
  }
};

const CollectionItem = ({
  collection,
  isSelected,
  managed,
  onClick,
}: CollectionItemProps) => {
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onClick}
      className={cn(
        "flex w-full text-left items-center px-3 py-1 rounded-md cursor-pointer transition-colors group mb-1",
        isSelected ? "bg-slate-200" : "hover:bg-slate-100",
      )}
    >
      {!!collection &&
        getCollectionIcon(managed ? undefined : collection.code, "mr-3")}
      <span
        title={collection?.name}
        className="flex-1 truncate text-body-14-regular text-slate-950"
      >
        {collection?.name ?? "No collection"}
      </span>
      {isSelected && (
        <Check aria-hidden className="ml-1 size-4 shrink-0 text-blue-800" />
      )}
      {!!collection && (
        <span className="inline-flex items-center justify-center w-4 h-4 text-descriptions-12-medium text-blue-800 bg-blue-75 group-hover:bg-white tracking-1p rounded-full ml-2 py-3 px-4 transition-colors">
          {collection.datasets?.length}
        </span>
      )}
    </button>
  );
};

export function CollectionsDropdown({
  collections,
  selectedCollection,
  onSelectCollection,
  disabled = false,
}: CollectionsDropdownProps) {
  const groups = [
    { label: "Platform", items: collections.apiCollections },
    {
      label: "My collections",
      items: collections.extraCollections,
      managed: true,
    },
  ].map((group) => ({
    ...group,
    items: group.items.filter((c) => c.datasets?.length),
  }));
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);
  const [portalPosition, setPortalPosition] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      const clickedInsideTrigger = dropdownRef.current?.contains(target);
      const clickedInsidePortal = portalRef.current?.contains(target);
      if (!clickedInsideTrigger && !clickedInsidePortal) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const visible = isOpen && portalPosition !== null;
  useEffect(() => {
    if (!visible) return;
    const trigger = triggerRef.current?.querySelector("button");
    const popup = portalRef.current;
    const current = popup?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    (current ?? popup?.querySelector("button"))?.focus();
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setIsOpen(false);
      trigger?.focus({ preventScroll: true });
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [visible]);

  // Recalculate dropdown position when opened and on resize/scroll
  useEffect(() => {
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const horizontalPadding = 8;
      const width = Math.min(256, viewportWidth - 2 * horizontalPadding);
      const verticalGap = 8;

      const left = Math.max(
        horizontalPadding,
        Math.min(rect.left, viewportWidth - width - horizontalPadding),
      );

      // Always render above the button with a fixed gap; translateY(-100%) handles height
      const top = rect.top - verticalGap;

      setPortalPosition((previous) =>
        previous?.top === top &&
        previous.left === left &&
        previous.width === width
          ? previous
          : { top, left, width },
      );
    };

    if (isOpen) {
      updatePosition();
      const id = requestAnimationFrame(updatePosition);
      window.addEventListener("resize", updatePosition);
      window.addEventListener("scroll", updatePosition, true);
      window.addEventListener("transitionend", updatePosition);
      return () => {
        cancelAnimationFrame(id);
        window.removeEventListener("resize", updatePosition);
        window.removeEventListener("scroll", updatePosition, true);
        window.removeEventListener("transitionend", updatePosition);
      };
    }
  }, [isOpen]);

  const handleSelect = (collection: Collection | null) => {
    const isSameSelection =
      selectedCollection &&
      collection &&
      selectedCollection.id === collection.id;
    triggerRef.current?.querySelector("button")?.focus({ preventScroll: true });
    onSelectCollection(isSameSelection ? null : collection);
    setIsOpen(false);
  };

  return (
    <div className="relative min-w-0" ref={dropdownRef}>
      <div ref={triggerRef} className="flex">
        <Button
          variant="outline"
          aria-expanded={isOpen}
          onClick={() => !disabled && setIsOpen(!isOpen)}
          disabled={disabled}
          className="flex min-w-0 items-center gap-2"
        >
          {selectedCollection ? (
            getCollectionIcon(
              collections.extraCollections.some(
                (c) => c.id === selectedCollection.id,
              )
                ? undefined
                : selectedCollection.code,
            )
          ) : (
            <PackagePlus
              strokeWidth={1.25}
              className="w-4 h-4 shrink-0 text-icon"
            />
          )}
          <span title={selectedCollection?.name} className="truncate max-w-32">
            {selectedCollection ? selectedCollection.name : "Collections"}
          </span>
        </Button>
      </div>

      {isOpen &&
        portalPosition &&
        createPortal(
          <div
            ref={portalRef}
            className="fixed bg-white rounded-lg shadow-lg border border-slate-200 z-[1000] max-h-96 overflow-y-auto scroll-pb-12 will-change-transform"
            style={{
              top: portalPosition.top,
              left: portalPosition.left,
              width: portalPosition.width,
              maxHeight: Math.min(384, portalPosition.top - 8),
              transform: "translateY(-100%)",
            }}
          >
            {/* No Collection Option */}
            <div className="p-1">
              <CollectionItem
                collection={null}
                isSelected={!selectedCollection}
                onClick={() => handleSelect(null)}
              />
            </div>

            {collections.failure && (
              <div className="space-y-2 p-3 text-sm">
                <div role="alert" className="text-red-700">
                  <ErrorMessage
                    error={{
                      ...collections.failure.error,
                      text:
                        collections.failure.scope === "platform"
                          ? "Couldn’t load platform collections."
                          : "Couldn’t load collections.",
                    }}
                  />
                </div>
                <Button
                  variant="outline"
                  size="smPlus"
                  onClick={collections.failure.retry}
                >
                  Try again
                </Button>
              </div>
            )}
            {collections.isLoading ? (
              <p role="status" className="p-3 text-sm text-gray-650">
                Loading collections…
              </p>
            ) : !collections.failure && groups.every((g) => !g.items.length) ? (
              <p className="p-3 text-sm text-gray-650">
                No collections available
              </p>
            ) : (
              groups.map(
                ({ label, items, managed }) =>
                  items.length > 0 && (
                    <div key={label} className="px-1">
                      <div className="text-descriptions-12-medium text-slate-450 uppercase tracking-wider m-2">
                        {label}
                      </div>
                      {items.map((collection) => (
                        <CollectionItem
                          key={collection.id}
                          collection={collection}
                          managed={managed}
                          isSelected={selectedCollection?.id === collection.id}
                          onClick={() => handleSelect(collection)}
                        />
                      ))}
                    </div>
                  ),
              )
            )}
            <Link
              href={APP_ROUTES.COLLECTIONS.ROOT}
              className="sticky bottom-0 block bg-white border-t border-slate-200 text-sm font-medium p-3 text-blue-850 hover:underline"
            >
              Manage my collections
            </Link>
          </div>,
          document.body,
        )}
    </div>
  );
}
