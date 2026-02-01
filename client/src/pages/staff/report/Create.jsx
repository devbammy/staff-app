import { useState } from 'react';
import { toast } from 'sonner';
import { createReport } from '../../../api/staff';
import styles from './report.module.scss';

const Create = ({ onClose }) => {
  const [formData, setFormData] = useState({
    title: '',
    department: '',
    message: '',
  });
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleInputChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.title || !formData.department || !formData.message || !file) {
      return toast.error('All fields and a report file are required');
    }

    try {
      setLoading(true);
      const data = new FormData();
      data.append('title', formData.title);
      data.append('department', formData.department);
      data.append('message', formData.message);
      data.append('file', file);

      const { success, message: resMsg } = await createReport(data);

      if (success) {
        toast.success(resMsg || 'Report submitted successfully');
        onClose(); // Close modal on success
      } else {
        toast.error(resMsg || 'Error submitting report');
      }
    } catch (err) {
      toast.error('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.createOverlay} onClick={onClose}>
      <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <h2>Submit Official Report</h2>
          <p>Please ensure all details are accurate before submitting.</p>
        </div>

        <form onSubmit={handleSubmit} className={styles.reportForm}>
          <div className={styles.inputGrid}>
            <div className={styles.field}>
              <label>Report Title</label>
              <input
                name="title"
                type="text"
                placeholder="e.g. Monthly Performance Review"
                value={formData.title}
                onChange={handleInputChange}
              />
            </div>

            <div className={styles.field}>
              <label>Department</label>
              <input
                name="department"
                type="text"
                placeholder="Your Department"
                value={formData.department}
                onChange={handleInputChange}
              />
            </div>
          </div>

          <div className={styles.field}>
            <label>Detailed Summary</label>
            <textarea
              name="message"
              rows="4"
              placeholder="Briefly describe the contents of this report..."
              value={formData.message}
              onChange={handleInputChange}
            ></textarea>
          </div>

          <div className={styles.fileField}>
            <label>Attachment</label>
            <div className={styles.uploadArea}>
              <input
                id="file-upload"
                type="file"
                className={styles.hiddenInput}
                accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg"
                onChange={(e) => setFile(e.target.files[0])}
              />
              <label htmlFor="file-upload" className={styles.fileLabel}>
                {file ? (
                  <div className={styles.fileSelected}>
                    <span className={styles.fileName}>{file.name}</span>
                    <span className={styles.changeFile}>Change File</span>
                  </div>
                ) : (
                  <div className={styles.placeholder}>
                    <span className={styles.icon}>📁</span>
                    <span>Click to upload or drag and drop</span>
                    <small>PDF, Word, or Excel (Max 10MB)</small>
                  </div>
                )}
              </label>
            </div>
          </div>

          <div className={styles.modalActions}>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={styles.submitBtn}
              disabled={loading}
            >
              {loading ? 'Processing...' : 'Submit Report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default Create;
