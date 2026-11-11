import jwt from 'jsonwebtoken';
import Staff from '../models/Staff.js';
import generateToken from '../utils/generateToken.js';

let seq = 0;

export const createStaff = (overrides = {}) => {
  seq += 1;
  return Staff.create({
    name: `Staff ${seq}`,
    email: `staff${seq}@test.local`,
    password: 'password123',
    role: 'staff',
    salary: 100000,
    ...overrides,
  });
};

export const staffCookie = (staff) =>
  `staffToken=${generateToken(staff._id, staff.role)}`;

export const adminCookie = () =>
  `adminToken=${jwt.sign(
    { role: 'admin', email: process.env.ADMIN_EMAIL },
    process.env.JWT_SECRET,
    { expiresIn: '1h' },
  )}`;
