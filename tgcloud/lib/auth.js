
// ==================================================
// Telegram Chat Automation
// Admin Authentication
// Author: SHAWON
// ==================================================

// Primary Admin Telegram Numeric User ID
const ADMIN_USER_ID = 'xxxxxxxxx'; // Replace with your actual admin user ID

/**
 * Check whether a Telegram user is the Admin.
 *
 * Accepts:
 * - Telegram User object
 * - Numeric Telegram User ID
 */
export function isAdmin(user) {
  if (!user) {
    return false;
  }

  const userId =
    typeof user === 'object'
      ? user.id
      : user;

  if (userId === undefined || userId === null) {
    return false;
  }

  return String(userId) === ADMIN_USER_ID;
}

/**
 * Check Admin access from a Telegram message.
 */
export function isAdminMessage(message) {
  return isAdmin(message?.from);
}

/**
 * Check Admin access from a Mini App endpoint.
 *
 * ctx.initData.user is verified by Telegram Serverless.
 */
export function isAdminEndpoint(ctx) {
  return isAdmin(ctx?.initData?.user);
}

/**
 * Return a standard authorization result.
 */
export function checkAdmin(user) {
  if (isAdmin(user)) {
    return {
      authorized: true,
      role: 'admin'
    };
  }

  return {
    authorized: false,
    role: 'user',
    error: 'ADMIN_ACCESS_REQUIRED'
  };
}
           