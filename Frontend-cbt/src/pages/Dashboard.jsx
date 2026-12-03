import { useAuth } from '../context/AuthContext';
import AdminDashboard from './dashboard/AdminDashboard';
import StudentDashboard from './dashboard/StudentDashboard';

const Dashboard = ({ socket }) => {
  const { user } = useAuth();

  const isStudent =
    user?.role?.toLowerCase() === 'siswa';

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <header>
        <h1 className="text-2xl font-bold text-on-surface">
          Halo, {user?.nama || 'Pengguna'}! 👋
        </h1>
      </header>

      {isStudent ? (
        <StudentDashboard socket={socket} />
      ) : (
        <AdminDashboard socket={socket} />
      )}
    </div>
  );
};

export default Dashboard;