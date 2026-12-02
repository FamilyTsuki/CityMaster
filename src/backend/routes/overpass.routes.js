import express from 'express';
import { OverpassController } from '../controllers/OverpassController.js';
import { authenticateToken } from '../middleware/auth.js';
import { overpassRateLimiter } from '../middleware/security.js';

const router = express.Router();

router.post('/', overpassRateLimiter, authenticateToken, OverpassController.proxyQuery);

export default router;
