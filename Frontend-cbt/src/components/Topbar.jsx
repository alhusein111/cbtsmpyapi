import { Menu, Bell, ChevronRight, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const Topbar = ({ toggleSidebar }) => {
  const { user, logout } = useAuth();

  return (
    <header
      className="
        flex
        h-16
        w-full
        shrink-0
        items-center
        justify-between
        border-b
        border-outline-variant
        bg-surface-container-lowest
        px-4
        sm:px-6
        text-primary
        font-medium
        print:hidden
      "
    >

      {/* =====================================================
          MOBILE MENU + BRAND
      ===================================================== */}
      <div className="flex items-center gap-3">

        <button
          type="button"
          onClick={toggleSidebar}
          className="
            flex
            items-center
            justify-center
            rounded-lg
            p-2
            text-on-surface-variant
            transition-colors
            duration-200
            hover:bg-surface-container
            hover:text-primary
            md:hidden
          "
          aria-label="Buka menu navigasi"
        >
          <Menu size={24} />
        </button>

        <div className="text-base font-bold text-primary sm:text-lg md:hidden">
          SMP YAPI
        </div>

      </div>


      {/* =====================================================
          BREADCRUMBS DESKTOP
      ===================================================== */}
      <div className="hidden items-center gap-2 text-sm text-on-surface-variant md:flex">
        <span>CBT Portal</span>

        <ChevronRight size={16} />

        <span className="font-semibold text-primary">
          Dashboard
        </span>
      </div>


      {/* =====================================================
          RIGHT ACTIONS
      ===================================================== */}
      <div className="flex items-center gap-2 sm:gap-4">

        {/* Notification */}
        <button
          type="button"
          className="
            rounded-full
            p-2
            text-on-surface-variant
            transition-all
            hover:bg-surface-container
            hover:text-primary
          "
          aria-label="Notifikasi"
        >
          <Bell size={20} />
        </button>


        {/* Separator */}
        <div className="hidden h-8 w-px bg-outline-variant sm:block" />


        {/* ===================================================
            PROFILE + LOGOUT
        =================================================== */}
        <div className="flex items-center gap-2 sm:gap-3">

          {/* Nama & Role - Desktop */}
          <div className="hidden text-right md:block">
            <p className="text-sm font-bold text-on-surface">
              {user?.nama || 'Administrator'}
            </p>

            <p className="text-xs capitalize text-on-surface-variant">
              {user?.role || 'Admin'}
            </p>
          </div>


          {/* Avatar */}
          <div
            className="
              flex
              h-9
              w-9
              shrink-0
              items-center
              justify-center
              overflow-hidden
              rounded-full
              border
              border-outline-variant
              bg-primary
              font-bold
              text-white
            "
          >
            {user?.nama ? (
              <span>
                {user.nama.charAt(0).toUpperCase()}
              </span>
            ) : (
              <img
                src="https://api.dicebear.com/7.x/avataaars/svg?seed=Admin"
                alt="Profile"
                className="h-full w-full object-cover"
              />
            )}
          </div>


          {/* Logout */}
          <button
            type="button"
            onClick={logout}
            className="
              group
              relative
              rounded-full
              p-2
              text-error
              transition-all
              duration-300
              ease-in-out
              hover:bg-error/10
            "
            aria-label="Keluar"
          >
            <LogOut
              size={20}
              className="
                transition-transform
                duration-300
                ease-in-out
                group-hover:translate-x-1
                group-hover:scale-110
              "
            />

            {/* Tooltip */}
            <span
              className="
                pointer-events-none
                absolute
                right-0
                top-full
                mt-2
                w-max
                rounded
                bg-surface-container-highest
                px-2
                py-1
                text-xs
                font-medium
                text-on-surface-variant
                opacity-0
                shadow-sm
                transition-opacity
                duration-300
                group-hover:opacity-100
              "
            >
              Keluar
            </span>
          </button>

        </div>

      </div>

    </header>
  );
};

export default Topbar;