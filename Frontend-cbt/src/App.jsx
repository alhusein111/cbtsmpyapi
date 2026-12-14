import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { Toaster } from 'sonner';
import SettingsProvider from './context/SettingsContext'; 

// === IMPORT SOCKET.IO ===
import { io } from 'socket.io-client';

import MainLayout from './layouts/MainLayout';
import Login from './pages/auth/Login';
import ProtectedRoute from './components/ProtectedRoute';
import ManajemenSiswa from './pages/master/ManajemenSiswa';
import ManajemenStaf from './pages/master/ManajemenStaf';
import ManajemenKelasMapel from './pages/master/ManajemenKelasMapel';
import LiveMonitoring from './pages/exams/LiveMonitoring';
import CreateQuestion from './pages/banksoal/CreateQuestion'; 
import ManajemenUjian from './pages/exams/ManajemenUjian';
import BankSoalList from './pages/exams/BankSoalList'; 
import EditQuestion from './pages/banksoal/EditQuestion'; 
import Pengaturan from './pages/master/Pengaturan';
import Dashboard from './pages/Dashboard';
import CbtArena from './pages/exams/CbtArena';
import HasilKelas from './pages/hasil/HasilKelas';
import DaftarHasilUjian from './pages/hasil/DaftarHasilUjian';
import DetailSiswa from './pages/hasil/DetailSiswa';
import KoreksiEssay from './pages/hasil/KoreksiEssay';
import FullActivityLog from './pages/exams/FullActivityLog';
import KehadiranUjian from './pages/hasil/KehadiranUjian';
import AnalisisSoal from './pages/hasil/AnalisisSoal';


// Import halaman modul E-Raport
import InputNilaiRaport from './pages/raport/InputNilaiRaport';
import DataKewalian from './pages/raport/DataKewalian';
import LegerNilai from './pages/raport/LegerNilai';
import CetakRaport from './pages/raport/CetakRaport';
import MonitoringRaport from './pages/raport/MonitoringRaport';

const backendUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000'; 
const socket = io(backendUrl); 

function App() {
  useEffect(() => {
    let isChecking = false;

    const checkAppVersion = async () => {
      // Lewati jika offline atau sedang di ruang pengerjaan ujian agar tidak mengganggu siswa
      if (!navigator.onLine || isChecking) return;
      if (window.location.pathname.startsWith('/cbt-arena')) return;

      isChecking = true;
      try {
        const response = await fetch(`/version.json?t=${Date.now()}`, {
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache'
          }
        });

        if (!response.ok) return;
        const data = await response.json();
        const latestVersion = String(data?.version || '');
        if (!latestVersion) return;

        const currentVersion = localStorage.getItem('cbt_app_version');

        // Kunjungan pertama kali: simpan versi aktif tanpa reload
        if (!currentVersion) {
          localStorage.setItem('cbt_app_version', latestVersion);
          return;
        }

        // Jika versi di server berbeda dengan versi yang tersimpan di WebView/browser
        if (currentVersion !== latestVersion) {
          // Cegah infinite reload loop
          const alreadyReloadedFor = sessionStorage.getItem('cbt_reloaded_version');
          if (alreadyReloadedFor === latestVersion) return;

          sessionStorage.setItem('cbt_reloaded_version', latestVersion);
          localStorage.setItem('cbt_app_version', latestVersion);

          // Bersihkan cache tampilan lama, pertahankan cache gambar soal & localStorage
          if ('caches' in window) {
            const cacheNames = await caches.keys();
            await Promise.all(
              cacheNames
                .filter((name) => name !== 'cbt-media-cache-v1')
                .map((name) => caches.delete(name))
            );
          }

          // Muat ulang bersih dengan cache-buster query
          const url = new URL(window.location.href);
          url.searchParams.set('v', latestVersion);
          window.location.replace(url.toString());
        }
      } catch (err) {
        // Abaikan diam-diam jika jaringan tidak stabil
      } finally {
        isChecking = false;
      }
    };

    checkAppVersion();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkAppVersion();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return (
    <BrowserRouter>
      <Toaster richColors position="top-right" /> 

      <SettingsProvider>
        <AuthProvider>
          <Routes>
            {/* Rute Publik */}
            <Route path="/login" element={<Login />} />

            {/* Rute Privat (Dilindungi) */}
            <Route element={<ProtectedRoute />}>
              
              {/* ========================================================= */}
              {/* 1. RUTE UJIAN (FULL SCREEN, TANPA SIDEBAR & TANPA TOPBAR) */}
              {/* ========================================================= */}
              <Route path="/cbt-arena/:examId" element={<CbtArena />} />

              {/* ========================================================= */}
              {/* 2. RUTE DASHBOARD & ADMIN (DENGAN MAIN LAYOUT)            */}
              {/* ========================================================= */}
              <Route path="/" element={<MainLayout />}>
                <Route index element={<Dashboard socket={socket} />} />
                
                <Route path="master/siswa" element={<ManajemenSiswa />} />
                <Route path="master/staf" element={<ManajemenStaf />} />
                <Route path="master/kelasmapel" element={<ManajemenKelasMapel />} />
                
                <Route path="exams/live" element={<LiveMonitoring socket={socket} />} />
                <Route path="/admin/logs" element={<FullActivityLog />} />

                <Route path="/hasil/ujian" element={<DaftarHasilUjian />} />
                <Route path="/hasil/kehadiran" element={<KehadiranUjian />} />
                <Route path="/hasil/kelas/:exam_id" element={<HasilKelas />} />
                <Route path="/hasil/koreksi-essay/:exam_id" element={<KoreksiEssay />} />
                <Route path="/hasil/siswa-detail/:student_exam_id" element={<DetailSiswa />} />
                <Route path="/hasil/analisis" element={<AnalisisSoal />} />
                <Route path="/hasil/analisis/:exam_id" element={<AnalisisSoal />} />
                
                <Route path="exams" element={<ManajemenUjian />} /> 
                <Route path="exams/:examId/questions" element={<BankSoalList />} /> 
                <Route path="exams/:examId/questions/create" element={<CreateQuestion />} />
                <Route path="exams/:examId/questions/:questionId/edit" element={<EditQuestion />} />

                <Route path="/raport/input-nilai" element={<InputNilaiRaport />} />
                <Route path="/raport/kewalian" element={<DataKewalian />} />
                <Route path="/raport/leger" element={<LegerNilai />} />
                <Route path="/raport/cetak" element={<CetakRaport />} />
                <Route path="/raport/monitoring" element={<MonitoringRaport />} />

                <Route path="master/pengaturan" element={<Pengaturan />} />
              </Route>

            </Route>

            {/* Rute Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </SettingsProvider>
    </BrowserRouter>
  );
}

export default App;