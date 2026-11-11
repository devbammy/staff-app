// Any signed-in staff member (new session cookie or legacy staffToken).
import { authenticate } from './auth.js';

const isStaff = authenticate();
export default isStaff;
