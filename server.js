import "dotenv/config";
import { initDB, isDatabasePending } from "./src/backend/config/database.js";
import { createApp } from "./src/backend/app.js";
import { User } from "./src/backend/models/User.js";
import { StaffService } from "./src/backend/services/StaffService.js";

if (!process.env.JWT_SECRET) {
  console.error("FATAL ERROR: JWT_SECRET environment variable is missing.");
  process.exit(1);
}

if (process.env.ADMIN_USERS || process.env.ADMINS) {
  console.warn(
    "[sécurité] ADMIN_USERS / ADMINS sont ignorés : un pseudo ne donne plus de droits. " +
      "Donnez le rôle avec `npm run make-admin -- <pseudo>` puis retirez la variable.",
  );
}

const port = process.env.PORT || 3000;

const usingDatabase = await initDB({
  onReady: async () => {
    await User.importFileUsersIntoDatabase();
    await StaffService.importApprovedApplications();
  },
});
if (!usingDatabase && !isDatabasePending()) {
  try {
    await StaffService.importApprovedApplications();
  } catch (error) {
    console.error(
      "[staff] Import des candidatures acceptées impossible :",
      error,
    );
  }
}
createApp().listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
