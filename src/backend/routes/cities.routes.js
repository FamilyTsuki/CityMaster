import express from 'express';
import fs from 'fs/promises';
import { CityController } from '../controllers/CityController.js';
import { authenticateToken, requireCityValidator } from '../middleware/auth.js';
import { cityGenerationRateLimiter } from '../middleware/security.js';
import { cityDataFile, isValidCityKey } from '../config/paths.js';

const router = express.Router();

/**
 * Chaque partie passe par /generate, qui répond aussitôt si la commune existe
 * déjà : seules les vraies générations (Overpass, écriture sur disque) sont
 * limitées.
 */
async function limitNewCities(req, res, next) {
  const cityKey = req.body?.cityKey;
  if (isValidCityKey(cityKey)) {
    try {
      const stats = await fs.stat(cityDataFile(cityKey));
      if (stats.size > 150) return next();
    } catch {
      // Fichier absent : génération, donc limitée.
    }
  }
  return cityGenerationRateLimiter(req, res, next);
}

router.get('/', authenticateToken, CityController.getCities);
router.post('/generate', authenticateToken, limitNewCities, CityController.generateCity);
router.get('/:key/difficulties', authenticateToken, CityController.getDifficulties);
router.patch('/:key/verify', requireCityValidator, CityController.toggleVerification);

export default router;
