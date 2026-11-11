import jwt from 'jsonwebtoken';
import type { Id } from '../types/common.js';
import { env } from '../config/env.js';

const generateToken = (id: Id, role: string): string =>
  jwt.sign({ id: String(id), role }, env.jwtSecret, { expiresIn: '1d' });

export default generateToken;
