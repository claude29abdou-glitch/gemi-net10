'use client';

import { useEffect, useState } from 'react';

export function usePermissions() {
  const [role, setRole] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/auth/me', { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => setRole(data?.user?.mustChangePassword ? '' : (data?.user?.role || '')))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  return {
    role,
    canManageEquipment: ['ADMIN', 'MATERIAL_ACCOUNTANT', 'STOREKEEPER'].includes(role),
    canManageConsumables: ['ADMIN', 'MATERIAL_ACCOUNTANT', 'STOREKEEPER'].includes(role),
    canRepair: ['ADMIN', 'TECHNICIAN'].includes(role),
    isAdmin: role === 'ADMIN',
  };
}
