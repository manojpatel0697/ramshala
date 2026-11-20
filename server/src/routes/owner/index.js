// Owner routes, one module per feature area.
import { Router } from 'express';
import classes from './classes.js';
import students from './students.js';
import staff from './staff.js';
import fees from './fees.js';
import academics from './academics.js';
import enquiries from './enquiries.js';
import knowledge from './knowledge.js';
import settings from './settings.js';

const r = Router();
r.use(classes, students, staff, fees, academics, enquiries, knowledge, settings);
export default r;
