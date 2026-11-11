import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  getMyDepartmentMembers,
  teamLeadAssignTask,
  teamLeadGetTasks,
} from '../../../api/manager';
import { formatDate } from '../../../components/formatHelper';
import CreateTask from '../../../components/create-task/CreateTask';
import ViewTask from '../../../components/view-task/ViewTask';
import styles from './task.module.scss';

const ManagerTask = () => {
  const [tasks, setTasks] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(null);

  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    assignedTo: '',
    dueDate: '',
  });

  const [filter, setFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const tasksPerPage = 6;

  const fetchTasks = async () => {
    setLoading(true);
    try {
      const res = await teamLeadGetTasks();
      console.log(res);

      if (res.success) {
        setTasks(res.data.tasks || res.tasks);
      }
    } catch {
      toast.error('Failed to fetch department tasks');
    } finally {
      setLoading(false);
    }
  };

  const fetchStaff = async () => {
    try {
      const res = await getMyDepartmentMembers();

      if (res.success) {
        setStaffList(res.members || res.data.members);
      }
    } catch {
      toast.error('Failed to fetch department members client');
    }
  };

  useEffect(() => {
    fetchTasks();
    fetchStaff();
  }, []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setNewTask((prev) => ({ ...prev, [name]: value }));
  };

  const handleCreateTask = async (e) => {
    e.preventDefault();
    try {
      const res = await teamLeadAssignTask(newTask);
      if (res.success) {
        toast.success('Task assigned successfully');
        fetchTasks();
        setShowCreateModal(false);
        setNewTask({ title: '', description: '', assignedTo: '', dueDate: '' });
      } else {
        toast.error(res.message || 'Failed to assign task'); // [UI-01]
      }
    } catch {
      toast.error('Failed to assign task');
    }
  };

  // Filter & Pagination Logic
  const filteredTasks =
    filter === 'all'
      ? tasks
      : tasks.filter((t) => t.status?.toLowerCase() === filter);

  const indexOfLast = currentPage * tasksPerPage;
  const indexOfFirst = indexOfLast - tasksPerPage;
  const currentTasks = filteredTasks.slice(indexOfFirst, indexOfLast);
  const totalPages = Math.ceil(filteredTasks.length / tasksPerPage);

  if (loading) return <p className={styles.loading}>Loading tasks...</p>;

  return (
    <div className={styles.tasks}>
      <div className={styles.pageHeader}>
        <div>
          <h3>Department Tasks</h3>
          <p className={styles.subtitle}>
            Manage and track your team's progress
          </p>
        </div>
        <div className={styles.headerActions}>
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setCurrentPage(1);
            }}
          >
            <option value="all">All Status</option>
            <option value="pending">Pending</option>
            <option value="in-progress">In Progress</option>
            <option value="completed">Completed</option>
          </select>
          <button
            className={styles.createBtn}
            onClick={() => setShowCreateModal(true)}
          >
            + Assign New Task
          </button>
        </div>
      </div>

      {filteredTasks?.length === 0 ? (
        <div className={styles.empty}>
          <p>No tasks found for this category.</p>
        </div>
      ) : (
        <div className={styles.contentWrapper}>
          <div className={styles.taskGrid}>
            {currentTasks.map((task) => (
              <div key={task._id} className={styles.taskCard}>
                <div className={styles.cardHeader}>
                  <h4>{task.title}</h4>
                  <span
                    className={`${styles.statusBadge} ${styles[task.status?.toLowerCase()]}`}
                  >
                    {task.status}
                  </span>
                </div>

                <div className={styles.cardBody}>
                  <p>
                    <strong>Assigned To:</strong>{' '}
                    {task.assignedTo?.name || 'Unknown'}
                  </p>
                  <p>
                    <strong>Due Date:</strong>{' '}
                    {task.dueDate ? formatDate(task.dueDate) : 'No deadline'}
                  </p>
                </div>
                <div className={styles.cardBody}>
                  <p style={{ textTransform: 'capitalize' }}>
                    <strong>Assigned By:</strong> {task.assignedBy || 'Unknown'}
                  </p>
                </div>

                <div className={styles.cardActions}>
                  <div className={styles.btnGroup}>
                    <button
                      className={styles.viewBtn}
                      onClick={() => setShowDetailsModal(task)}
                    >
                      View/Edit
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className={styles.pagination}>
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => p - 1)}
              >
                Prev
              </button>
              <span>
                Page {currentPage} of {totalPages}
              </span>
              <button
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}

      {showCreateModal && (
        <CreateTask
          handleCreateTask={handleCreateTask}
          newTask={newTask}
          handleChange={handleChange}
          staffList={staffList}
          setShowCreateModal={setShowCreateModal}
        />
      )}

      {showDetailsModal && (
        <ViewTask
          showDetailsModal={showDetailsModal}
          setShowDetailsModal={setShowDetailsModal}
          staffList={staffList}
          fetchTasks={fetchTasks}
          isTeamLead={true}
        />
      )}
    </div>
  );
};

export default ManagerTask;
