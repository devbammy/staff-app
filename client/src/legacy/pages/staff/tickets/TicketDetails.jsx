import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { closeTicket, getMyTickets, replyTicket } from '../../../api/staff';
import Loader from '../../../components/Loader';
import StaffHeader from '../../../components/StaffHeader';
import styles from './tickets.module.scss';

const TicketDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [ticket, setTicket] = useState(null);
  const [loading, setLoading] = useState(false);
  const [reply, setReply] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Ref to auto-scroll to bottom of chat
  const chatEndRef = useRef(null);

  const fetchTicket = async () => {
    try {
      setLoading(true);
      const { success, data } = await getMyTickets();
      if (success) {
        const found = data?.tickets.find((t) => t._id === id);
        setTicket(found);
      }
    } catch {
      toast.error('Error loading ticket');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTicket();
  }, [id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [ticket]);

  const handleReply = async (e) => {
    e.preventDefault();
    if (!reply.trim()) return;

    try {
      setRefreshing(true);
      // The server decides the sender role [SEC-05]
      const { success, message } = await replyTicket(id, { message: reply });
      if (success) {
        setReply('');
        fetchTicket();
      } else {
        toast.error(message || 'Error sending reply'); // [UI-01]
      }
    } catch {
      toast.error('Error sending reply');
    } finally {
      setRefreshing(false);
    }
  };

  const handleClose = async () => {
    if (window.confirm('Mark this issue as resolved and close the ticket?')) {
      try {
        setRefreshing(true);
        const { success, message } = await closeTicket(id);
        if (success) {
          toast.success('Ticket closed');
          navigate('/staff/tickets');
        } else {
          toast.error(message || 'Error closing ticket'); // [UI-01]
        }
      } catch {
        toast.error('Error closing ticket');
      } finally {
        setRefreshing(false);
      }
    }
  };

  if (loading || !ticket) return <Loader />;

  return (
    <div className={styles.detailsPage}>
      <StaffHeader title="Ticket Conversation" />

      <div className={styles.container}>
        <div className={styles.chatWrapper}>
          {/* Header Info Panel */}
          <div className={styles.chatHeader}>
            <button
              onClick={() => navigate('/staff/tickets')}
              className={styles.backLink}
            >
              ← Back to Tickets
            </button>
            <div className={styles.mainTitle}>
              <div className={styles.text}>
                <h2>{ticket.title}</h2>
                <span className={styles.category}>
                  {ticket.category || 'General Inquiry'}
                </span>
              </div>
              <span
                className={`${styles.statusBadge} ${
                  styles[ticket.status.toLowerCase()]
                }`}
              >
                {ticket.status}
              </span>
            </div>
          </div>

          {/* Conversation Area */}
          <div className={styles.messageThread}>
            {ticket.messages.map((msg, idx) => (
              <div
                key={idx}
                className={`${styles.messageWrapper} ${
                  msg.senderRole === 'staff' ? styles.staff : styles.admin
                }`}
              >
                <div className={styles.bubble}>
                  <p className={styles.senderName}>
                    {msg.senderRole === 'staff' ? 'You' : 'Admin Support'}
                  </p>
                  <p className={styles.text}>{msg.message}</p>
                </div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          {/* Input Area */}
          {ticket.status.toLowerCase() !== 'closed' ? (
            <form onSubmit={handleReply} className={styles.inputArea}>
              <textarea
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Write your response here..."
                rows="1"
              />
              <div className={styles.footerActions}>
                <button
                  type="button"
                  onClick={handleClose}
                  className={styles.closeBtn}
                  disabled={refreshing}
                >
                  Resolve & Close
                </button>
                <button
                  type="submit"
                  className={styles.sendBtn}
                  disabled={refreshing || !reply.trim()}
                >
                  {refreshing ? '...' : 'Send Reply'}
                </button>
              </div>
            </form>
          ) : (
            <div className={styles.closedNotice}>
              This ticket is closed. If you still need help, please open a new
              ticket.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TicketDetails;
