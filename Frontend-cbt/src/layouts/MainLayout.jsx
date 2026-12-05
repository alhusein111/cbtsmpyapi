import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import Topbar from '../components/Topbar';

const MainLayout = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // =========================================================
  // CEK ROLE USER
  // =========================================================
  let userRole = localStorage.getItem('role');

  // Fallback dari localStorage "user"
  if (!userRole) {
    const userString = localStorage.getItem('user');

    if (userString) {
      try {
        const userData = JSON.parse(userString);
        userRole = userData?.role;
      } catch (error) {
        console.error('Gagal membaca data user:', error);
      }
    }
  }

  const finalRole = userRole
    ? String(userRole).replace(/['"]/g, '').toLowerCase()
    : '';

  // =========================================================
  // SISWA TIDAK MENGGUNAKAN SIDEBAR
  // =========================================================
  const isStudent = finalRole === 'siswa';

  // =========================================================
  // SIDEBAR HANDLERS
  // =========================================================
  const toggleSidebar = () => {
    setIsSidebarOpen((prev) => !prev);
  };

  const closeSidebar = () => {
    setIsSidebarOpen(false);
  };

  return (
    <div
      className="
        flex
        min-h-screen
        overflow-hidden
        bg-surface
        print:block
        print:min-h-0
        print:overflow-visible
      "
    >

      {/* =====================================================
          SIDEBAR ADMIN / NON-SISWA
      ===================================================== */}
      {!isStudent && (
        <Sidebar
          isOpen={isSidebarOpen}
          onClose={closeSidebar}
        />
      )}

      {/* =====================================================
          MOBILE OVERLAY
          Hanya untuk user yang menggunakan Sidebar
      ===================================================== */}
      {!isStudent && isSidebarOpen && (
        <div
          className="
            fixed
            inset-0
            z-40
            bg-black/40
            md:hidden
            print:hidden
          "
          onClick={closeSidebar}
          aria-hidden="true"
        />
      )}

      {/* =====================================================
            MAIN AREA
        ===================================================== */}
        <div
          className={`
            flex
            min-w-0
            flex-1
            flex-col
            min-h-screen
            overflow-hidden
            print:block
            print:min-h-0
            print:overflow-visible
            print:ml-0

            ${isStudent ? '' : 'md:ml-64'}
          `}
        >

        {/* ===================================================
         TOPBAR
         Siswa tetap punya Topbar,
         tetapi tanpa tombol Sidebar
        =================================================== */}
        <div className="print:hidden">
          <Topbar
            toggleSidebar={isStudent ? undefined : toggleSidebar}
            showMenu={!isStudent}
          />
        </div>

        {/* ===================================================
            CONTENT
        =================================================== */}
        <main
          className="
            min-w-0
            flex-1
            overflow-y-auto
            bg-surface
            p-4
            sm:p-6
            print:block
            print:h-auto
            print:overflow-visible
            print:bg-white
            print:p-0
          "
        >
          <div className="mx-auto w-full max-w-7xl print:max-w-none">
            <Outlet />
          </div>
        </main>

      </div>

    </div>
  );
};

export default MainLayout;