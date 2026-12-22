"use client";

import { ConfirmationModal } from "@ui/ConfirmationModal";
import { MainHeader } from "@ui/MainHeader";
import { SidebarContent } from "@ui/SidebarContent";
import { SidebarHeader } from "@ui/SidebarHeader";
import { Toast } from "@ui/Toast";
import { Trash } from "lucide-react";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useCollections } from "@/contexts/CollectionsContext";
import { useApi } from "@/hooks/useApi";
import { clearConversationSelection } from "@/lib/chatSelection/conversationSelection";
import { clearSignedInSessionData } from "@/lib/clearSignedInSessionData";
import { logError } from "@/lib/logger";
import CollectionSettingsModal from "../CollectionSettingsModal";

// Below this width the open navigation (20rem) would take too much of the
// content column, so it starts collapsed; the user can still open it.
const NAVIGATION_OPEN_BY_DEFAULT_MIN_WIDTH = 1280;
const TABLET_MIN_WIDTH = 640;
const TABLET_MAX_WIDTH = 1024;
const MAIN_CONTENT_ID = "main-content";

type WidthRange = "mobile" | "compact" | "wide";

const widthRangeOf = (width: number): WidthRange => {
  if (width < TABLET_MIN_WIDTH) return "mobile";
  if (width < NAVIGATION_OPEN_BY_DEFAULT_MIN_WIDTH) return "compact";
  return "wide";
};

const COLLAPSED_NAVIGATION = "desktopNavigationCollapsed";

function desktopSidebarOpen() {
  try {
    return sessionStorage.getItem(COLLAPSED_NAVIGATION) !== "true";
  } catch {
    return true;
  }
}

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

interface DashboardLayoutProps {
  children: React.ReactNode;
}

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  const api = useApi();
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [hasToggledSidebar, setHasToggledSidebar] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isTablet, setIsTablet] = useState(false);
  const [isCollectionSettingsOpen, setIsCollectionSettingsOpen] =
    useState(false);
  const [deleteModalState, setDeleteModalState] = useState<{
    isVisible: boolean;
    conversationId: string;
    conversationName: string;
  }>({
    isVisible: false,
    conversationId: "",
    conversationName: "",
  });
  const [conversations, setConversations] = useState<any[]>([]);
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [toastType, setToastType] = useState<"success" | "error">("success");

  // The collections provider loads the lists, retries a failed one on the
  // next page, and every in-app change refreshes them; the layout asks only
  // on request (`forceCollectionsRefresh`).
  const { refreshAllCollections } = useCollections();
  const { data: session } = useSession();

  // Extract conversation ID from pathname if we're on a chat page
  const currentConversationId = pathname?.startsWith("/chat/")
    ? pathname.split("/")[2]
    : undefined;

  // Function to manually refresh collections when needed (e.g., after creating a collection)
  const _handleManualRefresh = () => {
    if (session) {
      refreshAllCollections();
    }
  };

  const widthRangeRef = useRef<WidthRange | null>(null);
  useIsomorphicLayoutEffect(() => {
    const handleResize = () => {
      const width = window.innerWidth;
      const range = widthRangeOf(width);
      setIsMobile(range === "mobile");
      setIsTablet(width >= TABLET_MIN_WIDTH && width < TABLET_MAX_WIDTH);
      if (range !== widthRangeRef.current) {
        widthRangeRef.current = range;
        setIsSidebarOpen(range === "wide" && desktopSidebarOpen());
      }
    };

    handleResize();

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Listen for tablet-only requests from pages to close the sidebar when opening right panels
  useEffect(() => {
    const handleRequestCloseSidebarForTablet = () => {
      if (isTablet) {
        setIsSidebarOpen(false);
      }
    };

    window.addEventListener(
      "requestCloseSidebarForTablet",
      handleRequestCloseSidebarForTablet,
    );
    return () => {
      window.removeEventListener(
        "requestCloseSidebarForTablet",
        handleRequestCloseSidebarForTablet,
      );
    };
  }, [isTablet]);

  // Listen for collection settings changes
  useEffect(() => {
    const handleCollectionSettingsChange = () => {
      // Force a re-render by using a dummy state update
      setIsCollectionSettingsOpen((prev) => prev);
    };

    const handleForceCollectionsRefresh = () => {
      // Force immediate refresh of collections
      refreshAllCollections();
    };

    window.addEventListener(
      "collectionSettingsChanged",
      handleCollectionSettingsChange,
    );
    window.addEventListener(
      "forceCollectionsRefresh",
      handleForceCollectionsRefresh,
    );

    return () => {
      window.removeEventListener(
        "collectionSettingsChanged",
        handleCollectionSettingsChange,
      );
      window.removeEventListener(
        "forceCollectionsRefresh",
        handleForceCollectionsRefresh,
      );
    };
  }, [refreshAllCollections]);

  const handleLogout = () => {
    clearSignedInSessionData();
    signOut({ callbackUrl: "/" });
  };

  const toggleSidebar = () => {
    setHasToggledSidebar(true);
    const nextOpen = !isSidebarOpen;
    flushSync(() => setIsSidebarOpen(nextOpen));
    const target = nextOpen ? closeButton : openButton;
    target.current?.focus({ preventScroll: true });
    // When opening the sidebar on tablets, notify pages to close their right panels
    if (nextOpen && isTablet) {
      window.dispatchEvent(new CustomEvent("sidebarOpenedForTablet"));
    } else if (widthRangeRef.current === "wide") {
      try {
        sessionStorage.setItem(COLLAPSED_NAVIGATION, String(!nextOpen));
      } catch {
        // Navigation still works when browser storage is blocked.
      }
    }
  };

  const handleDeleteConversation = (
    conversationId: string,
    conversationName: string,
  ) => {
    setDeleteModalState({
      isVisible: true,
      conversationId,
      conversationName,
    });
  };

  const handleConfirmDeleteConversation = async () => {
    if (deleteModalState.conversationId && api.hasToken) {
      try {
        await api.deleteConversation(deleteModalState.conversationId);
        clearConversationSelection(deleteModalState.conversationId);
        // Remove the conversation from local state immediately
        setConversations((prevConversations) =>
          prevConversations.filter(
            (conv) => conv.id !== deleteModalState.conversationId,
          ),
        );
        // Show success toast
        setToastType("success");
        setToastMessage("Conversation deleted successfully!");
        setShowToast(true);
      } catch (error) {
        logError("Failed to delete conversation", error);
        // Show error toast
        setToastType("error");
        setToastMessage("Failed to delete conversation");
        setShowToast(true);
      }
    }
    setDeleteModalState({
      isVisible: false,
      conversationId: "",
      conversationName: "",
    });
  };

  const handleConversationUpdate = (
    id: string,
    newName: string,
    newETag?: string,
  ) => {
    setConversations((prevConversations) =>
      prevConversations.map((conv) =>
        conv.id === id
          ? { ...conv, name: newName, eTag: newETag || conv.eTag }
          : conv,
      ),
    );
  };

  return (
    <div
      className={`min-h-screen bg-gray-50 flex ${hasToggledSidebar ? "" : "*:transition-none!"}`}
      style={{ ["--sidebar-offset" as any]: isSidebarOpen ? "20rem" : "0" }}
    >
      <a
        href={`#${MAIN_CONTENT_ID}`}
        onClick={() => {
          // The open phone sidebar covers main content completely.
          if (isMobile && isSidebarOpen)
            flushSync(() => setIsSidebarOpen(false));
          // Let the fragment jump use main's sticky-header scroll margin.
          mainRef.current?.focus({ preventScroll: true });
        }}
        className={`sr-only rounded-full border border-slate-350 bg-white text-sm font-medium text-gray-750 shadow-s3 focus-visible:not-sr-only focus-visible:fixed focus-visible:z-[60] focus-visible:inline-flex focus-visible:h-10 focus-visible:w-auto focus-visible:items-center focus-visible:px-4 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-850 focus-visible:top-20 ${
          isSidebarOpen && !isMobile
            ? "xl:focus-visible:top-4 focus-visible:left-[calc(var(--sidebar-offset)+1rem)] md:focus-visible:left-[calc(var(--sidebar-offset)+1.5rem)]"
            : "focus-visible:left-1/2 focus-visible:-translate-x-1/2"
        }`}
      >
        Skip to main content
      </a>
      {/* Sidebar: while collapsed it is off screen, so nothing in it takes
          focus or is read out. */}
      <aside
        inert={!isSidebarOpen}
        className={`fixed top-0 left-0 z-50 bg-white border-r border-gray-200 h-screen flex flex-col transition-transform duration-300 ease-in-out motion-reduce:transition-none ${
          isMobile ? "w-full" : "w-80"
        } ${isSidebarOpen ? "translate-x-0" : "-translate-x-full"} ${
          isMobile && isSidebarOpen ? "shadow-lg" : ""
        } overflow-x-hidden`}
      >
        {/* Sidebar Header */}
        <SidebarHeader
          toggleRef={closeButton}
          isMobile={isMobile}
          session={session as any}
          onToggleSidebar={toggleSidebar}
          onLogout={handleLogout}
        />

        {/* Sidebar Content */}
        <SidebarContent
          isSidebarOpen={isSidebarOpen}
          isMobile={isMobile}
          session={session}
          currentConversationId={currentConversationId}
          conversations={conversations}
          onMobileSidebarClose={() => isMobile && setIsSidebarOpen(false)}
          onDeleteConversation={handleDeleteConversation}
          onConversationUpdate={handleConversationUpdate}
          setConversations={setConversations}
        />
      </aside>

      {/* Mobile overlay removed for full-width sidebar without backdrop */}

      {/* Main content area */}
      <div
        inert={isMobile && isSidebarOpen}
        className={`flex-1 min-w-0 transition-[margin-left] duration-300 ease-in-out motion-reduce:transition-none ${
          isSidebarOpen && !isMobile ? "ml-80" : "ml-0"
        }`}
      >
        {/* Header */}
        <MainHeader
          toggleRef={openButton}
          isMobile={isMobile}
          isSidebarOpen={isSidebarOpen}
          session={session as any}
          onToggleSidebar={toggleSidebar}
          onLogout={handleLogout}
        />

        {/* Main Content */}
        <main
          ref={mainRef}
          id={MAIN_CONTENT_ID}
          tabIndex={-1}
          className="min-h-[calc(100vh-56px)] overflow-x-clip scroll-mt-18 bg-white focus:outline-none"
        >
          {children}
        </main>
      </div>

      {/* Collection Settings Modal */}
      <CollectionSettingsModal
        isVisible={isCollectionSettingsOpen}
        onClose={() => setIsCollectionSettingsOpen(false)}
      />

      {/* Delete Conversation Modal */}
      <ConfirmationModal
        isVisible={deleteModalState.isVisible}
        onClose={() =>
          setDeleteModalState({
            isVisible: false,
            conversationId: "",
            conversationName: "",
          })
        }
        onConfirm={handleConfirmDeleteConversation}
        title="Delete Chat"
        message1={`Are you sure you want to delete "${deleteModalState.conversationName}"?`}
        message2="This action cannot be undone."
        confirmText="Delete"
        cancelText="Cancel"
        confirmVariant="danger"
        icon={<Trash strokeWidth={2.5} className="w-8 h-8 text-red-550" />}
        isLoading={false}
      />

      {/* Toast for notifications */}
      <Toast
        message={toastMessage}
        isVisible={showToast}
        onClose={() => setShowToast(false)}
        type={toastType}
      />
    </div>
  );
}
