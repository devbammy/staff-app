import { z } from 'zod';
import { nonEmpty, objectId, optionalDate } from '../middleware/validate.js';

export const TASK_STATUSES = ['pending', 'in-progress', 'completed'] as const;

export const createTaskSchema = z.object({
  title: nonEmpty(200),
  description: z.string().trim().max(5000).optional(),
  assignedTo: objectId,
  dueDate: optionalDate,
});

// Admin / team lead edits. Fields not listed here can't be changed. [SEC-10]
export const updateTaskSchema = z
  .object({
    title: nonEmpty(200).optional(),
    description: z.string().trim().max(5000).optional(),
    assignedTo: objectId.optional(),
    dueDate: optionalDate,
    status: z.enum(TASK_STATUSES).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

// Assignee self-service: status and/or a comment only
export const staffTaskUpdateSchema = z
  .object({
    status: z.enum(TASK_STATUSES).optional(),
    comment: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((v) => v.status || v.comment, 'Provide a status or a comment');
