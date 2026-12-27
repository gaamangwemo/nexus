import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { getTokenExpirationTime } from '../utils/tokenExpiry';

interface AdminProtectedRouteProps {
  children: React.ReactNode;
}

export const AdminProtectedRoute: React.FC<AdminProtectedRouteProps> = ({ children }) => {
  const adminToken = localStorage.getItem('adminToken');
  const [sessionExpired, setSessionExpired] = useState(false);
  const expiresAt = adminToken ? getTokenExpirationTime(adminToken) : null;

  useEffect(() => {
    if (!adminToken) return;

    const clearExpiredSession = () => {
      localStorage.removeItem('adminToken');
      localStorage.removeItem('adminUser');
      setSessionExpired(true);
    };

    const remainingTime = expiresAt === null ? 0 : expiresAt - Date.now();
    if (remainingTime <= 0) {
      clearExpiredSession();
      return;
    }

    const timeout = window.setTimeout(clearExpiredSession, remainingTime);
    return () => window.clearTimeout(timeout);
  }, [adminToken, expiresAt]);

  if (!adminToken || sessionExpired) {
    return <Navigate to="/admin" replace />;
  }

  return <>{children}</>;
};
