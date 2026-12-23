// ==================================================
// Telegram Chat Automation
// Admin Authentication
// Author: SHAWON
// ==================================================

const ADMIN_USER_ID = '7300540803';

export function isAdmin(user) {
    if (!user) return false;

    const userId = typeof user === 'object'
        ? user.id
        : user;

    return userId !== undefined &&
        userId !== null &&
        String(userId) === ADMIN_USER_ID;
}

export function isAdminMessage(message) {
    return isAdmin(message?.from);
}

export function isAdminEndpoint(ctx) {
    return isAdmin(ctx?.initData?.user);
}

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