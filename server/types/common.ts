import type { Types } from 'mongoose';

/** An id as a string (from a request) or an ObjectId (from a document). */
export type Id = string | Types.ObjectId;

/** A Staff reference after `.populate('x', 'name email department')`. */
export interface PopulatedPerson {
  _id: Types.ObjectId;
  name?: string;
  email?: string;
  role?: string;
  department?: { _id?: Types.ObjectId; name?: string } | null;
}
