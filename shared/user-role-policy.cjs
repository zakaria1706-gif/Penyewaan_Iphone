function effectiveRole(user) {
  return user.is_super_admin === 1 || user.is_super_admin === true ? 'super_admin' : user.role
}

function hasRole(role, allowedRoles) {
  return allowedRoles.includes(role) || (role === 'super_admin' && allowedRoles.includes('admin'))
}

module.exports = { effectiveRole, hasRole }
