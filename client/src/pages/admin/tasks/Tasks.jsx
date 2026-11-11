import { useEffect, useState } from 'react';
import AdminHeader from '../../../components/AdminHeader';
import { toast } from 'sonner';
import {
  getTasks,
  deleteTask,
  updateTask,
  assignTask,
  getAllStaff,
} from '../../../api/admin';
import { formatDate } from '../../../components/formatHelper';
import styles from './tasks.module.scss';
import CreateTask from '../../../components/create-task/CreateTask';
import ViewTask from '../../../components/view-task/ViewTask';

const Tasks = () => {
  const [tasks, setTasks] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(null);

  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    assignedTo: '',
    department: '',
    dueDate: '',
  });

  const [filter, setFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const tasksPerPage = 6;

  const fetchTasks = async () => {
    setLoading(true);
    try {
      const res = await getTasks();
      if (res.success) setTasks(res.data.tasks);
    } catch {
      toast.error('Failed to fetch tasks');
    } finally {
      setLoading(false);
    }
  };

  const fetchStaff = async () => {
    try {
      const res = await getAllStaff();
      if (res.success) setStaffList(res.data.staff);
    } catch {
      toast.error('Failed to fetch staff');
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
      const res = await assignTask(newTask);
      if (res.success) {
        toast.success('Task assigned successfully');
        await fetchTasks();
        setShowCreateModal(false);
        setNewTask({
          title: '',
          description: '',
          assignedTo: '',
          department: '',
          dueDate: '',
        });
      } else {
        toast.error(res.message || 'Failed to assign task'); // [UI-01]
      }
    } catch {
      toast.error('Failed to assign task');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this task?')) return;
    try {
      setDeleting(true);
      const res = await deleteTask(id);
      if (res.success) {
        setTasks(tasks.filter((task) => task._id !== id));
        toast.success('Task deleted');
      } else {
        toast.error(res.message || 'Failed to delete task'); // [UI-01]
      }
    } catch {
      toast.error('Failed to delete task');
    } finally {
      setDeleting(false);
    }
  };

  const handleStatusChange = async (id, newStatus) => {
    try {
      const res = await updateTask(id, { status: newStatus });
      if (res.success) {
        setTasks(
          tasks.map((t) => (t._id === id ? { ...t, status: newStatus } : t)),
        );
        toast.success('Status updated');
      } else {
        toast.error(res.message || 'Failed to update status'); // [UI-01]
      }
    } catch {
      toast.error('Failed to update status');
    }
  };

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
      <AdminHeader />
      <div className={styles.pageHeader}>
        <h3>Task Management</h3>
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
            + Assign Task
          </button>
        </div>
      </div>

      {filteredTasks && filteredTasks?.length === 0 ? (
        <p className={styles.empty}>No tasks found.</p>
      ) : (
        <div className={styles.contentWrapper}>
          {/* Card Grid Container */}
          <div className={styles.taskGrid}>
            {currentTasks &&
              currentTasks?.map((task) => (
                <div
                  key={task._id}
                  className={
                    task?.assignedBy === 'Manager'
                      ? `${styles.taskCard} ${styles.systemAdmin}`
                      : styles.taskCard
                  }
                >
                  <div className={styles.cardHeader}>
                    <h4>{task?.title}</h4>
                    <span
                      className={`${styles.statusBadge} ${styles[task.status]}`}
                    >
                      {task?.status}
                    </span>
                  </div>

                  <div className={styles.cardBody}>
                    <p>
                      <strong>Assigned To:</strong>{' '}
                      {typeof task?.assignedTo === 'object' &&
                      task?.assignedTo !== null
                        ? task?.assignedTo?.name
                        : 'Unassigned'}
                    </p>

                    <p>
                      <strong>Dept:</strong>{' '}
                      {task?.assignedTo?.department?.name || '—'}
                    </p>
                    <p style={{ textTransform: 'capitalize' }}>
                      <strong>Assigned By:</strong>{' '}
                      {task?.assignedBy || 'Unassigned'}
                    </p>
                    <p>
                      <strong>Creation Date:</strong>{' '}
                      {task?.createdAt ? formatDate(task?.createdAt) : '—'}
                    </p>
                    <p>
                      <strong>Due Date:</strong>{' '}
                      {task?.dueDate ? formatDate(task?.dueDate) : '—'}
                    </p>
                  </div>

                  <div className={styles.cardActions}>
                    <select
                      value={task?.status}
                      onChange={(e) =>
                        handleStatusChange(task?._id, e.target.value)
                      }
                    >
                      <option value="pending">Pending</option>
                      <option value="in-progress">In Progress</option>
                      <option value="completed">Completed</option>
                    </select>

                    <div className={styles.btnGroup}>
                      <button
                        className={styles.viewBtn}
                        onClick={() => setShowDetailsModal(task)}
                      >
                        View
                      </button>
                      <button
                        className={styles.deleteBtn}
                        onClick={() => handleDelete(task?._id)}
                      >
                        {deleting ? '...' : 'Delete'}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className={styles.pagination}>
              {/* Prev Button */}
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
              >
                Prev
              </button>

              {/* Logic for Page Numbers */}
              {(() => {
                const pages = [];
                const range = 1; // Number of pages to show on either side of current page

                for (let i = 1; i <= totalPages; i++) {
                  // Show first page, last page, and pages around the current page
                  if (
                    i === 1 ||
                    i === totalPages ||
                    (i >= currentPage - range && i <= currentPage + range)
                  ) {
                    pages.push(
                      <button
                        key={i}
                        onClick={() => setCurrentPage(i)}
                        className={currentPage === i ? styles.activePage : ''}
                      >
                        {i}
                      </button>,
                    );
                  }
                  // Add ellipsis if there's a gap
                  else if (
                    i === currentPage - range - 1 ||
                    i === currentPage + range + 1
                  ) {
                    pages.push(
                      <span key={`sep-${i}`} style={{ padding: '0 5px' }}>
                        ...
                      </span>,
                    );
                  }
                }
                return pages;
              })()}

              {/* Next Button */}
              <button
                disabled={currentPage === totalPages}
                onClick={() =>
                  setCurrentPage((p) => Math.min(p + 1, totalPages))
                }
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
        />
      )}
    </div>
  );
};

export default Tasks;
