import mongoose from 'mongoose';

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    description: { type: String },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },
    assignedBy: {
      type: String,
      enum: ['Admin', 'Manager'],
      required: true,
    },

    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'in-progress', 'completed'],
      default: 'pending',
    },
    comments: [
      {
        text: { type: String },
        author: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff' },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    dueDate: { type: Date },
  },
  { timestamps: true },
);

const Task = mongoose.model('Task', taskSchema);
export default Task;
