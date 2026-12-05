import { NavLink } from 'react-router-dom';
import { useSettings } from '../context/SettingsContext';
import {
  LayoutDashboard,
  Users,
  Briefcase,
  BookOpen,
  Settings,
  Activity,
  FileText,
  BarChart2,
  UserCheck,
  PieChart
} from 'lucide-react';

const Sidebar = ({ isOpen, onClose }) => {
  const { settings } = useSettings();

  const backendBaseUrl = `${import.meta.env.VITE_API_URL}/uploads/logos/`;

  let userRole = localStorage.getItem('role');

  if (!userRole) {
    const userString = localStorage.getItem('user');

    if (userString) {
      try {
        const userData = JSON.parse(userString);
        userRole = userData?.role;
      } catch (error) {
        console.error('Gagal parsing data user:', error);
      }
    }
  }

  const finalRole = userRole
    ? String(userRole).replace(/['"]/g, '').toLowerCase()
    : 'tidak_diketahui';

  const menuItems = [
    {
      name: 'Dashboard',
      icon: LayoutDashboard,
      path: '/',
      adminOnly: false,
    },
    {
      name: 'Siswa',
      icon: Users,
      path: '/master/siswa',
      adminOnly: false,
    },
    {
      name: 'Staf',
      icon: Briefcase,
      path: '/master/staf',
      adminOnly: true,
    },
    {
      name: 'Kelas & Mapel',
      icon: FileText,
      path: '/master/kelasmapel',
      adminOnly: true,
    },
    {
      name: 'Manajemen Ujian',
      icon: BookOpen,
      path: '/exams',
      adminOnly: false,
    },
    {
      name: 'Live Monitor',
      icon: Activity,
      path: '/exams/live',
      adminOnly: false,
    },
    {
      name: 'Hasil Ujian',
      icon: BarChart2,
      path: '/hasil/ujian',
      adminOnly: false,
    },
    {
      name: 'Analisis Soal',
      icon: PieChart,
      path: '/hasil/analisis',
      adminOnly: false,
    },
    {
      name: 'Kehadiran Ujian',
      icon: UserCheck,
      path: '/hasil/kehadiran',
      adminOnly: false,
    },
    {
      name: 'Pengaturan',
      icon: Settings,
      path: '/master/pengaturan',
      adminOnly: false,
    },
  ];

  const filteredMenuItems = menuItems.filter((item) => {
    if (finalRole === 'siswa') {
      return item.name === 'Dashboard';
    }

    if (finalRole === 'admin') {
      return true;
    }

    return !item.adminOnly;
  });

  return (
    <aside
      className={`
        fixed
        inset-y-0
        left-0
        z-50
        w-64
        flex
        flex-col
        bg-surface-container-lowest
        border-r
        border-outline-variant
        transform
        transition-transform
        duration-300
        shadow-xl
        print:hidden

        ${isOpen ? 'translate-x-0' : '-translate-x-full'}

        md:translate-x-0
      `}
    >
      {/* =====================================================
          HEADER / LOGO SEKOLAH
      ===================================================== */}
      <div className="flex items-center gap-3 border-b border-outline-variant p-4">
        {settings?.logo_sekolah ? (
          <img
            src={`${backendBaseUrl}${settings.logo_sekolah}`}
            alt="Logo Sekolah"
            className="
              h-10
              w-10
              flex-shrink-0
              rounded-full
              object-cover
              bg-white
              shadow-sm
            "
          />
        ) : (
          <div
            className="
              flex
              h-10
              w-10
              flex-shrink-0
              items-center
              justify-center
              rounded-full
              bg-primary-container
              font-bold
              text-primary
            "
          >
            {settings?.nama_sekolah
              ? settings.nama_sekolah.charAt(0).toUpperCase()
              : 'S'}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold tracking-tight text-primary">
            {settings?.nama_sekolah || 'Memuat...'}
          </h1>

          <p className="truncate text-sm text-on-surface-variant">
            CBT & E-Raport Portal
          </p>
        </div>
      </div>

      {/* =====================================================
          NAVIGATION
      ===================================================== */}
      <div className="min-h-0 flex-1 overflow-y-auto py-4">
        <ul className="space-y-1 px-3">
          {filteredMenuItems.map((item) => {
            const Icon = item.icon;

            return (
              <li key={item.name}>
                <NavLink
                  to={item.path}
                  end={item.path === '/exams' || item.path === '/'}
                  onClick={onClose}
                  className={({ isActive }) =>
                    `
                    flex
                    items-center
                    gap-3
                    rounded-lg
                    px-4
                    py-3
                    font-medium
                    transition-all
                    duration-200

                    ${
                      isActive
                        ? 'rounded-l-none border-l-4 border-primary bg-primary-container/40 text-primary'
                        : 'text-on-surface-variant hover:bg-surface-container hover:text-primary'
                    }
                    `
                  }
                >
                  <Icon size={20} />
                  <span>{item.name}</span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
};

export default Sidebar;