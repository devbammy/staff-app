import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { createTicket, getMyTickets } from '../../../api/staff';
import Loader from '../../../components/Loader';
import StaffHeader from '../../../components/StaffHeader';
import { Link } from 'react-router-dom';
import styles from './tickets.module.scss';

const Tickets = () => {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [formData, setFormData] = useState({
    title: '',
    category: '',
    message: '',
  });

  const fetchTickets = async () => {
    try {
      setLoading(true);
      const { success, data } = await getMyTickets();
      if (success) setTickets(data.tickets);
    } catch {
      toast.error('Error fetching tickets');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTickets();
  }, []);

  const handleCreateTicket = async (e) => {
    e.preventDefault();
    if (!formData.title || !formData.message)
      return toast.error('Please fill required fields');

    try {
      setLoading(true);
      const { success, message } = await createTicket(formData);
      if (success) {
        toast.success('Ticket submitted successfully');
        setShowModal(false);
        setFormData({ title: '', category: '', message: '' });
        fetchTickets();
      } else {
        toast.error(message || 'Error creating ticket'); // [UI-01]
      }
    } catch {
      toast.error('Error creating ticket');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.ticketsPage}>
      <StaffHeader title="Support & Feedback" />

      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.titleInfo}>
            <h1>Help Desk</h1>
            <p>Raise a ticket for technical issues, feedback, or ideas.</p>
          </div>
          <button
            className={styles.createBtn}
            onClick={() => setShowModal(true)}
          >
            <span>+</span> New Ticket
          </button>
        </header>

        {loading && !showModal ? (
          <Loader text="Loading your conversations..." />
        ) : tickets.length === 0 ? (
          <div className={styles.emptyState}>
            <p>
              No tickets found. Have a question or an idea? Start a
              conversation!
            </p>
          </div>
        ) : (
          <div className={styles.ticketGrid}>
            {tickets.map((ticket) => (
              <Link
                to={`/staff/tickets/${ticket._id}`}
                key={ticket._id}
                className={styles.ticketCard}
              >
                <div className={styles.cardMain}>
                  <div
                    className={`${styles.statusDot} ${
                      styles[ticket.status.toLowerCase()]
                    }`}
                  />
                  <div className={styles.info}>
                    <h3>{ticket.title}</h3>
                    <span className={styles.categoryTag}>
                      {ticket.category || 'General'}
                    </span>
                  </div>
                </div>
                <div className={styles.cardMeta}>
                  <span
                    className={`${styles.badge} ${
                      styles[ticket.status.toLowerCase()]
                    }`}
                  >
                    {ticket.status}
                  </span>
                  <span className={styles.arrow}>→</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Modern Modal */}
      {showModal && (
        <div
          className={styles.modalOverlay}
          onClick={() => setShowModal(false)}
        >
          <div
            className={styles.modalContent}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <h3>Create New Ticket</h3>
              <p>Your request will be assigned to the relevant department.</p>
            </div>
            <form onSubmit={handleCreateTicket}>
              <div className={styles.inputGroup}>
                <label>Subject Title</label>
                <input
                  type="text"
                  placeholder="Summarize the issue"
                  value={formData.title}
                  onChange={(e) =>
                    setFormData({ ...formData, title: e.target.value })
                  }
                  required
                />
              </div>

              <div className={styles.inputGroup}>
                <label>Category</label>
                <select
                  value={formData.category}
                  onChange={(e) =>
                    setFormData({ ...formData, category: e.target.value })
                  }
                >
                  <option value="">Select category</option>
                  <option value="displeasure">Displeasure</option>
                  <option value="idea">Idea</option>
                  <option value="feedback">Feedback</option>
                  <option value="technical">Technical</option>
                  <option value="others">Others</option>
                </select>
              </div>

              <div className={styles.inputGroup}>
                <label>Detailed Message</label>
                <textarea
                  rows="5"
                  placeholder="Explain your request in detail..."
                  value={formData.message}
                  onChange={(e) =>
                    setFormData({ ...formData, message: e.target.value })
                  }
                  required
                />
              </div>

              <div className={styles.modalActions}>
                <button
                  type="button"
                  className={styles.cancelBtn}
                  onClick={() => setShowModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={styles.submitBtn}
                  disabled={loading}
                >
                  {loading ? 'Submitting...' : 'Send Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Tickets;
