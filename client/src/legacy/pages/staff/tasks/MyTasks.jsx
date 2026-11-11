import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import StaffHeader from '../../../components/StaffHeader';
import { formatDate } from '../../../components/formatHelper';
import { getMyTasks, updateMyTask } from '../../../api/staff';
import Loader from '../../../components/Loader';
import styles from './tasks.module.scss';

const MyTasks = () => {
  const [tasks, setTasks] = useState([]);
  const [taskCount, setTaskCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(null);
  const [comments, setComments] = useState({});

  const fetchTasks = async () => {
    try {
      const res = await getMyTasks();
      if (res?.success) {
        setTasks(res.data.tasks || []);
        setTaskCount(res.data.count || 0);
      }
    } catch {
      toast.error('Error fetching tasks');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTasks();
  }, []);

  const handleUpdate = async (id, status) => {
    setUpdating(id);
    const payload = status ? { status } : { comment: comments[id]?.trim() };

    try {
      const res = await updateMyTask(id, payload);
      if (res?.success) {
        toast.success(status ? `Status updated to ${status}` : 'Comment added');
        fetchTasks();
        if (!status) setComments((prev) => ({ ...prev, [id]: '' }));
      } else {
        toast.error(res?.message || 'Update failed'); // [UI-01]
      }
    } catch {
      toast.error('Update failed');
    } finally {
      setUpdating(null);
    }
  };

  if (loading) return <Loader text="Syncing your tasks..." />;

  return (
    <>
      <StaffHeader />
      <div className={styles.taskPageContainer}>
        <div className={styles.content}>
          <div className={styles.pageHeader}>
            <div>
              <h1>My Assignments</h1>
              <p>You have {taskCount} tasks total</p>
            </div>
          </div>

          <div className={styles.taskGrid}>
            {tasks.length === 0 ? (
              <div className={styles.emptyState}>
                <p>No tasks assigned to you right now. Enjoy the break! ☕</p>
              </div>
            ) : (
              tasks.map((task) => (
                <div
                  key={task._id}
                  className={
                    task?.assignedBy === 'Manager'
                      ? `${styles.taskCard} ${styles.systemAdmin}`
                      : styles.taskCard
                  }
                >
                  <div className={styles.cardTop}>
                    <div className={styles.titleArea}>
                      <span className={styles.deptBadge}>
                        Assigned by: {task.assignedByName || task.assignedBy}
                      </span>
                      <h3>{task.title}</h3>
                      <p>{task.description}</p>
                    </div>
                    <div className={styles.statusSection}>
                      <span
                        className={`${styles.statusLabel} ${
                          styles[task.status]
                        }`}
                      >
                        {task.status.replace('-', ' ')}
                      </span>
                      <small>Due: {formatDate(task.dueDate)}</small>
                    </div>
                  </div>

                  <div className={styles.actionArea}>
                    <div className={styles.commentBox}>
                      <input
                        type="text"
                        placeholder="Add a progress note..."
                        value={comments[task._id] || ''}
                        onChange={(e) =>
                          setComments({
                            ...comments,
                            [task._id]: e.target.value,
                          })
                        }
                        disabled={updating === task._id}
                      />
                      <button
                        onClick={() => handleUpdate(task._id)}
                        disabled={
                          !comments[task._id]?.trim() || updating === task._id
                        }
                      >
                        Post
                      </button>
                    </div>

                    <div className={styles.statusButtons}>
                      {task.status === 'pending' && (
                        <button
                          className={styles.btnStart}
                          onClick={() => handleUpdate(task._id, 'in-progress')}
                          disabled={updating === task._id}
                        >
                          Start Task
                        </button>
                      )}
                      {task.status === 'in-progress' && (
                        <button
                          className={styles.btnDone}
                          onClick={() => handleUpdate(task._id, 'completed')}
                          disabled={updating === task._id}
                        >
                          Complete
                        </button>
                      )}
                      {task.status === 'completed' && (
                        <span className={styles.finishedCheck}>✓ Finished</span>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </>
  );
};

export default MyTasks;
