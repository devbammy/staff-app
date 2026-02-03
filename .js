useEffect(() => {
  const controller = new AbortController();

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      const results = await Promise.allSettled([
        getAllStaff(),
        getTasks(),
        getPendingAttendance(),
        getAllTickets(),
        getAttendanceForWeek(),
      ]);

      // Extract values safely
      const [staffRes, taskRes, attendanceRes, ticketRes, weekRes] =
        results.map((r) => (r.status === 'fulfilled' ? r.value : null));

      setSummary({
        staffCount: staffRes?.data?.staff?.length ?? 0,
        taskCount: taskRes?.data?.count ?? 0,
        pendingAttendance: attendanceRes?.data?.count ?? 0,
        ticketCount: ticketRes?.data?.tickets?.length ?? 0,
      });

      // ... rest of your logic
    } finally {
      setLoading(false);
    }
  };

  fetchDashboardData();
  return () => controller.abort(); // Cleanup
}, []);
