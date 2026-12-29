import { createContext, useContext, useState, useEffect } from 'react';

const AdminSidebarContext = createContext();

const isDesktopViewport = () =>
  typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;

export const AdminSidebarProvider = ({ children }) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    if (!isDesktopViewport()) return false;
    const saved = localStorage.getItem('admin_sidebar_open');
    return saved !== null ? saved === 'true' : true;
  });

  useEffect(() => {
    if (!isSidebarOpen) {
      document.documentElement.classList.add('admin-sidebar-collapsed');
    } else {
      document.documentElement.classList.remove('admin-sidebar-collapsed');
    }
  }, [isSidebarOpen]);

  // Keep desktop preference intact while auto-collapsing when shrinking to mobile width.
  useEffect(() => {
    let wasDesktop = isDesktopViewport();
    const handleResize = () => {
      const nowDesktop = isDesktopViewport();
      if (wasDesktop && !nowDesktop) {
        setIsSidebarOpen(false);
      } else if (!wasDesktop && nowDesktop) {
        const saved = localStorage.getItem('admin_sidebar_open');
        setIsSidebarOpen(saved !== null ? saved === 'true' : true);
      }
      wasDesktop = nowDesktop;
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggleSidebar = () => {
    setIsSidebarOpen((prev) => {
      const next = !prev;
      if (isDesktopViewport()) {
        localStorage.setItem('admin_sidebar_open', String(next));
      }
      return next;
    });
  };

  const closeSidebar = () => {
    setIsSidebarOpen(false);
    if (isDesktopViewport()) {
      localStorage.setItem('admin_sidebar_open', 'false');
    }
  };

  const openSidebar = () => {
    setIsSidebarOpen(true);
    if (isDesktopViewport()) {
      localStorage.setItem('admin_sidebar_open', 'true');
    }
  };

  return (
    <AdminSidebarContext.Provider value={{ isSidebarOpen, toggleSidebar, openSidebar, closeSidebar }}>
      {children}
    </AdminSidebarContext.Provider>
  );
};

export const useAdminSidebar = () => {
  const ctx = useContext(AdminSidebarContext);
  if (!ctx) {
    return {
      isSidebarOpen: true,
      toggleSidebar: () => {},
      openSidebar: () => {},
      closeSidebar: () => {},
    };
  }
  return ctx;
};
