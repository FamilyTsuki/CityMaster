import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

export const configureHelmet = () => {
  const isProd = process.env.NODE_ENV === 'production';
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // Aucun script inline ni attribut on*= : une injection HTML ne peut pas
        // exécuter de code. 'unsafe-eval' reste requis par Turf.js, qui génère
        // des fonctions avec new Function dès son chargement.
        scriptSrc: ["'self'", "'unsafe-eval'", "https://unpkg.com", "https://cdn.jsdelivr.net", "https://accounts.google.com"],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://unpkg.com", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com", "https://accounts.google.com"],
        imgSrc: ["'self'", "data:", "blob:", "https://*.global.ssl.fastly.net", "https://*.cartocdn.com", "https://*.tile.openstreetmap.org", "https://*.openstreetmap.org", "https://server.arcgisonline.com", "https://*.arcgisonline.com", "https://unpkg.com", "https://*.googleusercontent.com"],
        fontSrc: ["'self'", "data:", "https://fonts.gstatic.com", "https://fonts.googleapis.com"],
        connectSrc: ["'self'", "https://*.global.ssl.fastly.net", "https://*.cartocdn.com", "https://*.tile.openstreetmap.org", "https://*.openstreetmap.org", "https://overpass-api.de", "https://unpkg.com", "https://cdn.jsdelivr.net", "https://server.arcgisonline.com", "https://*.arcgisonline.com", "https://fonts.googleapis.com", "https://fonts.gstatic.com", "https://accounts.google.com", "https://*.googleusercontent.com"],
        frameSrc: ["'self'", "https://accounts.google.com"],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: isProd ? [] : null,
      },
    },
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
    crossOriginOpenerPolicy: false,
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'deny' },
    xssFilter: true,
    noSniff: true,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
  });
};

export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again in 15 minutes.' }
});

export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2500,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.originalUrl?.startsWith('/api/rooms'),
  message: { error: 'Rate limit exceeded. Please slow down your requests.' }
});

// Génération d'une commune : requêtes Overpass lourdes et fichier écrit sur disque.
export const cityGenerationRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many city generations. Please try again later.' }
});

// Relais Overpass : secours du client quand le fichier de la ville manque.
export const overpassRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many map requests. Please slow down.' }
});

export const roomRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 6000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Room request limit exceeded. Please slow down.' }
});
