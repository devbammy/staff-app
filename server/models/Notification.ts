import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    title: String,
    message: String,
    recipients: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Staff' }],
    readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Staff' }],
    senderRole: {
      type: String,
      enum: ['Admin', 'Manager'],
      required: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
    },
  },
  { timestamps: true },
);

export default mongoose.model('Notification', notificationSchema);
