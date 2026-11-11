import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import type { AuthAdmin } from '../types/express.js';

const isAdmin: RequestHandler = (req, res, next) => {
  try {
    const token: string | undefined = req.cookies?.adminToken; // cookie only

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized - Admin login required',
      });
    }

    const decoded = jwt.verify(token, env.jwtSecret);

    if (typeof decoded === 'string' || decoded.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied - Admin privileges required',
      });
    }

    req.admin = { role: 'admin', email: String(decoded.email) } satisfies AuthAdmin;
    next();
  } catch (error) {
    if (!env.isTest) console.error('Admin Auth Error:', error.message);
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired admin session',
    });
  }
};

export default isAdmin;
