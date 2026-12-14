import React, { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useSettings } from '../context/SettingsContext';
import api from '../api/axiosConfig';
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
  PieChart,
  GraduationCap,
  ChevronDown,
  ChevronRight,
  Edit3,
  HeartHandshake,
  Table,
  Printer,
  CheckSquare
} from 'lucide-react';

const Sidebar = ({ isOpen, onClose }) => {
  const { settings } = useSettings();
  const location = useLocation();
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

  // State status wali kelas khusus untuk role guru
  const [isWaliKelas, setIsWaliKelas] = useState(false);

  // State buka/tutup dropdown E-Raport (otomatis terbuka jika URL diawali /raport)
  const [isRaportOpen, setIsRaportOpen] = useState(
    location.pathname.startsWith('/raport')
  );

  useEffect(() => {
    if (location.pathname.startsWith('/raport')) {
      setIsRaportOpen(true);
    }
  }, [location.pathname]);

  // Cek apakah guru yang login merupakan Wali Kelas di tahun ajaran aktif
  useEffect(() => {
    let isMounted = true;

    const checkWaliKelasStatus = async () => {
      if (finalRole !== 'guru') {
        setIsWaliKelas(false);
        return;
      }

      try {
        const activeYearId = localStorage.getItem('activeYearId');
        const res = await api.get('/api/homeroom/my-classes', {
          params: activeYearId ? { academic_year_id: activeYearId } : {}
        });

        if (isMounted && res.data?.success) {
          const classes = res.data.classes || [];
          setIsWaliKelas(classes.length > 0);
        }
      } catch (error) {
        console.error('Gagal memeriksa status wali kelas:', error);
        if (isMounted) setIsWaliKelas(false);
      }
    };

    checkWaliKelasStatus();
    return () => {
      isMounted = false;
    };
  }, [finalRole]);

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
      name: 'E-Raport',
      icon: GraduationCap,
      isParent: true,
      adminOnly: false,
      children: [
        {
          name: 'Input & Katrol Nilai',
          icon: Edit3,
          path: '/raport/input-nilai',
          roles: ['admin', 'guru'],
        },
        {
          name: 'Data Kewalian & Sikap',
          icon: HeartHandshake,
          path: '/raport/kewalian',
          roles: ['admin', 'guru'],
          waliKelasOnlyForGuru: true,
        },
        {
          name: 'Leger / DKN Kelas',
          icon: Table,
          path: '/raport/leger',
          roles: ['admin', 'guru', 'kepala_sekolah'],
          waliKelasOnlyForGuru: true,
        },
        {
          name: 'Cetak Raport',
          icon: Printer,
          path: '/raport/cetak',
          roles: ['admin', 'guru', 'kepala_sekolah'],
          waliKelasOnlyForGuru: true,
        },
        {
          name: 'Monitoring Progress',
          icon: CheckSquare,
          path: '/raport/monitoring',
          roles: ['admin', 'kepala_sekolah', 'guru'],
          waliKelasOnlyForGuru: true,
        },
      ],
    },
    {
      name: 'Pengaturan',
      icon: Settings,
      path: '/master/pengaturan',
      adminOnly: false,
    },
  ];

  const filteredMenuItems = menuItems
    .filter((item) => {
      if (finalRole === 'siswa') {
        return item.name === 'Dashboard';
      }
      if (finalRole === 'admin') {
        return true;
      }
      return !item.adminOnly;
    })
    .map((item) => {
      if (item.isParent && Array.isArray(item.children)) {
        return {
          ...item,
          children: item.children.filter((child) => {
            if (child.roles && !child.roles.includes(finalRole)) {
              return false;
            }
            if (finalRole === 'guru' && child.waliKelasOnlyForGuru && !isWaliKelas) {
              return false;
            }
            return true;
          }),
        };
      }
      return item;
    })
    .filter((item) => !item.isParent || (item.children && item.children.length > 0));

  const isRaportSectionActive = location.pathname.startsWith('/raport');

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
      {/* HEADER / LOGO SEKOLAH */}
      <div className="flex items-center gap-3 border-b border-outline-variant p-4">
        {settings?.logo_sekolah ? (
          <img
            src={`${backendBaseUrl}${settings.logo_sekolah}`}
            alt="Logo Sekolah"
            className="h-10 w-10 flex-shrink-0 rounded-full object-cover bg-white shadow-sm"
          />
        ) : (
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-primary-container font-bold text-primary">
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

      {/* NAVIGATION */}
      <div className="min-h-0 flex-1 overflow-y-auto py-4">
        <ul className="space-y-1 px-3">
          {filteredMenuItems.map((item) => {
            const Icon = item.icon;

            if (item.isParent) {
              return (
                <li key={item.name} className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setIsRaportOpen((prev) => !prev)}
                    className={`
                      w-full
                      flex
                      items-center
                      justify-between
                      rounded-lg
                      px-4
                      py-3
                      font-medium
                      transition-all
                      duration-200
                      ${
                        isRaportSectionActive
                          ? 'bg-primary-container/30 text-primary font-semibold'
                          : 'text-on-surface-variant hover:bg-surface-container hover:text-primary'
                      }
                    `}
                  >
                    <div className="flex items-center gap-3">
                      <Icon size={20} />
                      <span>{item.name}</span>
                    </div>
                    {isRaportOpen ? (
                      <ChevronDown size={16} className="text-slate-400" />
                    ) : (
                      <ChevronRight size={16} className="text-slate-400" />
                    )}
                  </button>

                  {isRaportOpen && (
                    <ul className="ml-6 border-l-2 border-slate-200 pl-2 space-y-1 py-1 animate-in fade-in duration-200">
                      {item.children.map((child) => {
                        const ChildIcon = child.icon;
                        return (
                          <li key={child.name} className="relative">
                            <span className="absolute -left-2 top-1/2 w-2.5 border-t-2 border-slate-200" />
                            <NavLink
                              to={child.path}
                              onClick={onClose}
                              className={({ isActive }) =>
                                `
                                flex
                                items-center
                                gap-2.5
                                rounded-lg
                                px-3
                                py-2
                                text-[13px]
                                font-medium
                                transition-all
                                duration-200
                                ${
                                  isActive
                                    ? 'bg-primary-container/50 text-primary font-bold shadow-xs'
                                    : 'text-on-surface-variant hover:bg-surface-container hover:text-primary'
                                }
                                `
                              }
                            >
                              <ChildIcon size={15} className="shrink-0" />
                              <span className="truncate">{child.name}</span>
                            </NavLink>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            }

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