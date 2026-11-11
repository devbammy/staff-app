import { useEffect, useState, useRef } from 'react';
import { toast } from 'sonner';
import { getAllTickets, replyTicketAsAdmin } from '../../../api/admin';
import Loader from '../../../components/Loader';
import styles from './tickets.module.scss';

const ManageTickets = () => {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [reply, setReply] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const chatEndRef = useRef(null);

  const fetchTickets = async () => {
    try {
      setLoading(true);
      const { success, data } = await getAllTickets();
      if (success) setTickets(data?.tickets);
    } catch {
      toast.error('Error fetching tickets');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTickets();
  }, []);

  // Auto-scroll to bottom of chat when message is added or ticket selected
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selected]);

  const handleReply = async (e) => {
    e.preventDefault();
    if (!reply.trim()) return toast.error('Please enter a message');

    try {
      setRefreshing(true);
      // The server decides the sender role [SEC-05]
      const {
        success,
        data,
        message: msg,
      } = await replyTicketAsAdmin(selected._id, { message: reply });
      if (success) {
        toast.success(msg);
        setReply('');
        // Use the server's updated ticket; reading `tickets` here gave the
        // stale pre-refetch copy, so the new reply didn't show
        if (data?.ticket) setSelected(data.ticket);
        await fetchTickets();
      } else {
        toast.error(msg || 'Error sending reply'); // [UI-01]
      }
    } catch {
      toast.error('Error sending reply');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className={styles.manageTickets}>
      <div className={styles.pageHeader}>
        <div>
          <span className={styles.badge}>Support Center</span>
          <h2>Ticket Management</h2>
        </div>
        <button onClick={fetchTickets} className={styles.refreshBtn}>
          Refresh List
        </button>
      </div>

      {loading ? (
        <Loader text="Loading support queue..." />
      ) : (
        <div className={styles.mainContainer}>
          {/* Sidebar Ticket List */}
          <aside className={styles.sidebar}>
            <div className={styles.sidebarHeader}>
              <span>Active Tickets ({tickets.length})</span>
            </div>
            <div className={styles.ticketList}>
              {tickets.map((ticket) => (
                <div
                  key={ticket._id}
                  className={`${styles.ticketCard} ${
                    selected?._id === ticket._id ? styles.active : ''
                  }`}
                  onClick={() => setSelected(ticket)}
                >
                  <div className={styles.ticketInfo}>
                    <h4>{ticket.title}</h4>
                    <p>{ticket.category || 'General Support'}</p>
                  </div>
                  <div
                    className={`${styles.statusDot} ${styles[ticket.status]}`}
                  ></div>
                </div>
              ))}
              {tickets.length === 0 && (
                <p className={styles.emptyText}>No tickets found</p>
              )}
            </div>
          </aside>

          {/* Ticket Detail & Chat View */}
          <main className={styles.chatArea}>
            {selected ? (
              <div className={styles.chatWrapper}>
                <header className={styles.chatHeader}>
                  <div className={styles.clientInfo}>
                    <div className={styles.avatar}>
                      {selected.createdBy?.name?.charAt(0) || 'U'}
                    </div>
                    <div>
                      <h3>{selected.title}</h3>
                      <p>
                        {selected.createdBy?.name || 'Unknown User'} •{' '}
                        {selected.createdBy?.email}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`${styles.statusBadge} ${
                      styles[selected.status]
                    }`}
                  >
                    {selected.status}
                  </span>
                </header>

                <div className={styles.messageThread}>
                  {selected.messages.map((msg, idx) => (
                    <div
                      key={idx}
                      className={`${styles.messageGroup} ${
                        msg.senderRole === 'admin'
                          ? styles.adminSide
                          : styles.staffSide
                      }`}
                    >
                      <div className={styles.bubble}>
                        <span className={styles.roleLabel}>
                          {msg.senderRole === 'admin'
                            ? 'Support Admin'
                            : 'Staff Member'}
                        </span>
                        <p>{msg.message}</p>
                      </div>
                    </div>
                  ))}
                  <div ref={chatEndRef} />
                </div>

                {selected.status !== 'closed' ? (
                  <form onSubmit={handleReply} className={styles.replySection}>
                    <textarea
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      placeholder="Write your response here..."
                      rows="3"
                    ></textarea>
                    <div className={styles.replyActions}>
                      <button
                        type="submit"
                        disabled={refreshing || !reply.trim()}
                      >
                        {refreshing ? 'Sending...' : 'Send Response'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className={styles.closedNotice}>
                    This ticket has been marked as closed.
                  </div>
                )}
              </div>
            ) : (
              <div className={styles.noSelection}>
                <div className={styles.placeholderIcon}>✉️</div>
                <h3>Select a ticket to view conversation</h3>
                <p>
                  Choose a ticket from the left panel to start responding to
                  staff inquiries.
                </p>
              </div>
            )}
          </main>
        </div>
      )}
    </div>
  );
};

export default ManageTickets;
