import { createContext, useContext, useEffect, useState } from 'react';
import { fetchTeamLeadDashboard, fetchTeamNotifications } from '../api/manager';

const TeamLeadContext = createContext();

export const TeamLeadProvider = ({ children }) => {
  const [dashboard, setDashboard] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = async () => {
    setLoading(true);
    const res = await fetchTeamLeadDashboard();

    if (res?.success) {
      setDashboard(res.data);
    }
    setLoading(false);
  };

  const loadNotifications = async () => {
    const res = await fetchTeamNotifications();

    if (res?.success) {
      const dataArray = res.notifications || res.data.data || [];
      setNotifications(dataArray);
    } else {
      setNotifications([]);
    }
  };

  useEffect(() => {
    loadDashboard();
    loadNotifications();
  }, []);

  return (
    <TeamLeadContext.Provider
      value={{
        dashboard,
        notifications,
        loading,
        reload: loadDashboard,
        loadNotifications,
      }}
    >
      {children}
    </TeamLeadContext.Provider>
  );
};

export const useManager = () => {
  const context = useContext(TeamLeadContext);
  if (!context) {
    throw new Error('useManager must be used within a TeamLeadProvider');
  }
  return context;
};
