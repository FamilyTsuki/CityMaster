#!/bin/sh
echo "Installation des dependances Node.js..."
if ! npm ci --omit=dev; then
  echo "npm ci a echoue, repli sur npm install sans reecrire package-lock.json"
  npm install --omit=dev --no-package-lock
fi
echo "Demarrage de CityMaster..."
npm run start
