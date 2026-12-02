import { User, getUserRole, ZONE_ROLES } from '../models/User.js';
import { UserZone } from '../models/UserZone.js';
import { ModeratorApplication } from '../models/ModeratorApplication.js';

export class StaffService {
  static async getAccess(user) {
    if (!user) return { role: 'player', cities: [] };
    const role = getUserRole(user);
    const cities = ZONE_ROLES.includes(role) ? await UserZone.getCities(user.username) : [];
    return { role, cities };
  }

  static async listStaff() {
    const [staff, zones] = await Promise.all([User.listStaff(), UserZone.getAllByUser()]);
    return staff.map((member) => ({
      ...member,
      cities: ZONE_ROLES.includes(member.role) ? zones.get(member.username.toLowerCase().trim()) || [] : [],
    }));
  }

  static async grantCity(username, city, grantedBy) {
    const user = await User.findByUsername(username);
    if (!user) return null;
    await UserZone.add(user.username, city.key, city.name || city.key, grantedBy);
    if (getUserRole(user) === 'player') {
      return User.setRole(user.username, 'moderator');
    }
    return user;
  }

  static async revokeCity(username, cityKey, revokedBy) {
    const user = await User.findByUsername(username);
    if (!user) return null;
    await UserZone.remove(user.username, cityKey);
    await ModeratorApplication.revokeApproved(user.username, cityKey, revokedBy);
    if (getUserRole(user) === 'moderator' && (await UserZone.getCities(user.username)).length === 0) {
      return User.setRole(user.username, 'player');
    }
    return user;
  }

  static async setRole(username, role, changedBy) {
    const user = await User.setRole(username, role);
    if (!user) return null;
    if (role === 'player') {
      await UserZone.clear(user.username);
      await ModeratorApplication.revokeApproved(user.username, null, changedBy);
    }
    return user;
  }

  static async importApprovedApplications() {
    const approved = await ModeratorApplication.getAll('approved');
    for (const application of approved) {
      await StaffService.grantCity(
        application.username,
        { key: application.city_key, name: application.city_name },
        application.reviewed_by,
      );
    }
    return approved.length;
  }
}
