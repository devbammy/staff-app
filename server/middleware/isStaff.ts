// Any signed-in account (session cookie).
import { authenticate } from './auth.js';

const isStaff = authenticate();
export default isStaff;
